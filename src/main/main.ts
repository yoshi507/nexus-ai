import {
  app,
  BrowserWindow,
  clipboard,
  desktopCapturer,
  dialog,
  ipcMain,
  Menu,
  Notification,
  shell,
  session,
  systemPreferences,
  WebContentsView,
  type DownloadItem,
  type MenuItemConstructorOptions,
  type Rectangle,
  type Session,
  type WebContents
} from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { defaultProviders, normalizeProvider, type Provider } from './providers';
import {
  defaultHibernateMinutes,
  msUntilHibernate,
  normalizeHibernateMinutes,
  type HibernateMinutes
} from './hibernation';
import { isProviderPermissionAllowed, macMediaAccessTypes } from './permissions';
import {
  clampZoom,
  externalUrlToOpen,
  isNavigableUrl,
  normalizeAddressInput,
  safeDownloadName,
  shortcutAction,
  stepZoom,
  type ShortcutAction
} from './browser';

type AppSettings = {
  providers: Provider[];
  theme: 'dark' | 'light' | 'system';
  /** Liquid glass shell treatment, or solid (faster on old hardware). */
  glass: 'liquid' | 'solid';
  activeProviderId: string;
  hibernateAfterMinutes: HibernateMinutes;
  zoomByProvider: Record<string, number>;
};

type DownloadState = {
  id: number;
  filename: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  savePath: string;
};

type ProviderState = {
  providerId: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  url: string;
  title: string;
  zoom: number;
  error?: string;
};

const settingsPath = (): string => path.join(app.getPath('userData'), 'settings.json');

function loadSettings(): AppSettings {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
    if (parsed && typeof parsed === 'object') {
      const saved = parsed as Partial<AppSettings>;
      if (Array.isArray(saved.providers)) {
        const providers = saved.providers.map((provider) => normalizeProvider(provider));
        if (new Set(providers.map((provider) => provider.id)).size !== providers.length) {
          throw new Error('Saved providers contain duplicate identifiers.');
        }
        return {
          providers,
          theme: saved.theme === 'light' || saved.theme === 'system' ? saved.theme : 'dark',
          activeProviderId: typeof saved.activeProviderId === 'string' ? saved.activeProviderId : '',
          glass: saved.glass === 'solid' ? 'solid' : 'liquid',
          hibernateAfterMinutes: normalizeHibernateMinutes(saved.hibernateAfterMinutes),
          zoomByProvider:
            saved.zoomByProvider && typeof saved.zoomByProvider === 'object'
              ? Object.fromEntries(
                  Object.entries(saved.zoomByProvider).map(([id, zoom]) => [id, clampZoom(zoom)])
                )
              : {}
        };
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      console.error('Unable to read Nexus AI settings; starting with defaults.', error);
    }
  }
  return {
    providers: [...defaultProviders],
    theme: 'dark',
    glass: 'liquid',
    activeProviderId: 'chatgpt',
    hibernateAfterMinutes: defaultHibernateMinutes,
    zoomByProvider: {}
  };
}

let settings: AppSettings;
let mainWindow: BrowserWindow | null = null;
let activeProviderId = '';
let settingsViewOpen = false;
const providerViews = new Map<string, WebContentsView>();
const providerSessions = new Map<string, Session>();
/** Providers whose view was destroyed to save memory; session data is kept. */
const hibernatedProviderIds = new Set<string>();
const hibernateTimers = new Map<string, NodeJS.Timeout>();
const providerLastUsedAt = new Map<string, number>();
const providerLastUrl = new Map<string, string>();
const downloads = new Map<number, DownloadState>();
let nextDownloadId = 1;

function emitDownloads(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('download-state', [...downloads.values()].slice(-5));
}

function sendToRenderer(channel: string, payload: unknown): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send(channel, payload);
}

function saveSettings(): void {
  fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
  fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), { mode: 0o600 });
}

function isTrustedRenderer(sender: Electron.WebContents): boolean {
  return mainWindow !== null && sender === mainWindow.webContents;
}

function emitProviderState(providerId: string, error?: string): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  const view = providerViews.get(providerId);
  if (!view) {
    const provider = settings.providers.find((item) => item.id === providerId);
    const state: ProviderState = {
      providerId,
      loading: false,
      canGoBack: false,
      canGoForward: false,
      url: providerLastUrl.get(providerId) ?? provider?.url ?? '',
      title: provider?.name ?? '',
      zoom: clampZoom(settings.zoomByProvider[providerId] ?? 1),
      ...(error ? { error } : {})
    };
    mainWindow.webContents.send('provider-state', state);
    return;
  }
  const webContents = view.webContents;
  const state: ProviderState = {
    providerId,
    loading: webContents.isLoading(),
    canGoBack: webContents.navigationHistory.canGoBack(),
    canGoForward: webContents.navigationHistory.canGoForward(),
    url: webContents.getURL(),
    title: webContents.getTitle(),
    zoom: webContents.getZoomFactor(),
    ...(error ? { error } : {})
  };
  mainWindow.webContents.send('provider-state', state);
}

/**
 * Install the permission policy from permissions.ts on a provider
 * session. Both Electron paths must be handled: the request handler
 * (e.g. `getUserMedia()`) and the synchronous check handler
 * (`navigator.permissions.query()` and Chromium's pre-flight checks).
 * Handling only one leaves voice sites able to connect a call but
 * unable to capture or play audio. Device access (HID/serial/USB)
 * and Bluetooth choosers are denied outright.
 */
function configureProviderSession(providerSession: Session): void {
  providerSession.setPermissionRequestHandler((webContents, permission, callback, details) => {
    const requestingUrl =
      details.requestingUrl || webContents?.getURL() || '';
    if (!isProviderPermissionAllowed(permission, requestingUrl)) {
      callback(false);
      return;
    }
    if (permission === 'media' && process.platform === 'darwin') {
      // macOS gates microphone/camera behind TCC as well; without an
      // explicit ask the capture stream can come back silent/dead.
      const mediaTypes = (details as { mediaTypes?: string[] }).mediaTypes;
      void Promise.all(
        macMediaAccessTypes(mediaTypes).map((mediaType) =>
          systemPreferences.askForMediaAccess(mediaType).catch(() => false)
        )
      ).then((grants) => callback(grants.every(Boolean)));
      return;
    }
    callback(true);
  });
  providerSession.setPermissionCheckHandler((_webContents, permission, requestingOrigin) =>
    isProviderPermissionAllowed(permission, requestingOrigin)
  );
  providerSession.setDevicePermissionHandler(() => false);
  providerSession.setSpellCheckerEnabled(true);
  try {
    providerSession.setSpellCheckerLanguages(['en-GB', 'en-US']);
  } catch {
    // Language packs vary by platform; spellcheck stays on with defaults.
  }

  // Screen share: let the user pick a screen/window in a native dialog.
  // The site only gets a stream after that explicit choice.
  providerSession.setDisplayMediaRequestHandler((request, callback) => {
    void (async () => {
      try {
        const sources = await desktopCapturer.getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 0, height: 0 }
        });
        if (sources.length === 0 || !mainWindow) {
          callback({});
          return;
        }
        const choices = sources.slice(0, 8);
        const result = await dialog.showMessageBox(mainWindow, {
          type: 'question',
          title: 'Share your screen?',
          message: 'A website wants to share your screen. Choose what to share:',
          buttons: [...choices.map((source) => source.name.slice(0, 60)), 'Cancel'],
          cancelId: choices.length,
          defaultId: choices.length
        });
        const chosen = choices[result.response];
        callback(chosen ? { video: chosen } : {});
      } catch {
        callback({});
      }
    })();
    void request;
  });

  providerSession.on('will-download', (_event, item: DownloadItem) => {
    void handleDownload(item);
  });
}

async function handleDownload(item: DownloadItem): Promise<void> {
  const filename = safeDownloadName(item.getFilename());
  const options = {
    title: 'Save download',
    defaultPath: path.join(app.getPath('downloads'), filename)
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) {
    item.cancel();
    return;
  }
  item.setSavePath(result.filePath);
  const id = nextDownloadId;
  nextDownloadId += 1;
  const state: DownloadState = {
    id,
    filename,
    receivedBytes: 0,
    totalBytes: item.getTotalBytes(),
    state: 'progressing',
    savePath: result.filePath
  };
  downloads.set(id, state);
  emitDownloads();
  item.on('updated', (_event, downloadState) => {
    state.receivedBytes = item.getReceivedBytes();
    state.totalBytes = item.getTotalBytes();
    state.state = downloadState === 'interrupted' ? 'interrupted' : 'progressing';
    emitDownloads();
  });
  item.once('done', (_event, downloadState) => {
    state.receivedBytes = item.getReceivedBytes();
    state.state =
      downloadState === 'completed'
        ? 'completed'
        : downloadState === 'cancelled'
          ? 'cancelled'
          : 'interrupted';
    emitDownloads();
    if (state.state === 'completed' && Notification.isSupported()) {
      const notification = new Notification({
        title: 'Download complete',
        body: filename
      });
      notification.on('click', () => shell.showItemInFolder(state.savePath));
      notification.show();
    }
  });
}

function providerSession(providerId: string): Session {
  const existing = providerSessions.get(providerId);
  if (existing) return existing;
  const providerSession = session.fromPartition(`persist:nexus-${providerId}`);
  configureProviderSession(providerSession);
  providerSessions.set(providerId, providerSession);
  return providerSession;
}

function clearHibernateTimer(providerId: string): void {
  const timer = hibernateTimers.get(providerId);
  if (timer) clearTimeout(timer);
  hibernateTimers.delete(providerId);
}

function scheduleHibernation(providerId: string): void {
  clearHibernateTimer(providerId);
  const delay = msUntilHibernate(
    {
      isActive: providerId === activeProviderId,
      hasView: providerViews.has(providerId),
      lastUsedAt: providerLastUsedAt.get(providerId) ?? Date.now()
    },
    settings.hibernateAfterMinutes,
    Date.now()
  );
  if (delay === null) return;
  const timer = setTimeout(() => hibernateProvider(providerId), delay);
  timer.unref?.();
  hibernateTimers.set(providerId, timer);
}

function scheduleAllHibernation(): void {
  for (const provider of settings.providers) scheduleHibernation(provider.id);
}

/**
 * Destroy a hidden provider's view to free its memory. The persistent
 * session partition is deliberately left alone, so the sign-in survives
 * and the site reloads (at its last page) when selected again.
 * The active provider is never hibernated.
 */
function hibernateProvider(providerId: string): boolean {
  if (providerId === activeProviderId) return false;
  const view = providerViews.get(providerId);
  if (!view) return false;
  clearHibernateTimer(providerId);
  const currentUrl = view.webContents.getURL();
  if (isNavigableUrl(currentUrl)) providerLastUrl.set(providerId, currentUrl);
  mainWindow?.contentView.removeChildView(view);
  view.webContents.close();
  providerViews.delete(providerId);
  hibernatedProviderIds.add(providerId);
  emitProviderState(providerId);
  sendMainWindowState();
  return true;
}


function activeContents(): WebContents | null {
  return providerViews.get(activeProviderId)?.webContents ?? null;
}

function applyZoom(providerId: string, zoom: number): number {
  const clamped = clampZoom(zoom);
  settings.zoomByProvider[providerId] = clamped;
  saveSettings();
  providerViews.get(providerId)?.webContents.setZoomFactor(clamped);
  sendToRenderer('browser-toast', `Zoom ${Math.round(clamped * 100)}%`);
  return clamped;
}

async function savePageAs(contents: WebContents): Promise<void> {
  const title = contents.getTitle().replace(/[^a-z0-9-_ ]/gi, '').trim() || 'page';
  const options = {
    title: 'Save page',
    defaultPath: path.join(app.getPath('downloads'), `${title}.html`),
    filters: [{ name: 'Web page', extensions: ['html'] }]
  };
  const result = mainWindow
    ? await dialog.showSaveDialog(mainWindow, options)
    : await dialog.showSaveDialog(options);
  if (result.canceled || !result.filePath) return;
  await contents.savePage(result.filePath, 'HTMLComplete');
  sendToRenderer('browser-toast', 'Page saved.');
}

function runShortcut(action: ShortcutAction, contents: WebContents, providerId: string, isPopup: boolean): void {
  if (typeof action === 'object') {
    const provider = settings.providers[action.providerIndex];
    if (provider && !isPopup) activateProvider(provider.id);
    return;
  }
  switch (action) {
    case 'reload':
      contents.reload();
      break;
    case 'hard-reload':
      contents.reloadIgnoringCache();
      break;
    case 'stop':
      if (contents.isLoading()) contents.stop();
      else if (!isPopup) sendToRenderer('browser-command', 'close-find');
      break;
    case 'back':
      if (contents.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
      break;
    case 'forward':
      if (contents.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
      break;
    case 'find':
      if (!isPopup) sendToRenderer('browser-command', 'find');
      break;
    case 'address':
      if (!isPopup) sendToRenderer('browser-command', 'address');
      break;
    case 'print':
      contents.print();
      break;
    case 'save-page':
      void savePageAs(contents).catch(() =>
        sendToRenderer('browser-toast', 'Could not save this page.')
      );
      break;
    case 'zoom-in':
      if (!isPopup) applyZoom(providerId, stepZoom(settings.zoomByProvider[providerId] ?? 1, 1));
      else contents.setZoomFactor(stepZoom(contents.getZoomFactor(), 1));
      break;
    case 'zoom-out':
      if (!isPopup) applyZoom(providerId, stepZoom(settings.zoomByProvider[providerId] ?? 1, -1));
      else contents.setZoomFactor(stepZoom(contents.getZoomFactor(), -1));
      break;
    case 'zoom-reset':
      if (!isPopup) applyZoom(providerId, 1);
      else contents.setZoomFactor(1);
      break;
    case 'fullscreen':
      if (mainWindow) mainWindow.setFullScreen(!mainWindow.isFullScreen());
      break;
    case 'next-provider':
    case 'previous-provider': {
      if (isPopup || settings.providers.length === 0) break;
      const index = settings.providers.findIndex((provider) => provider.id === activeProviderId);
      const delta = action === 'next-provider' ? 1 : -1;
      const next =
        settings.providers[(index + delta + settings.providers.length) % settings.providers.length];
      if (next) activateProvider(next.id);
      break;
    }
  }
}

async function buildContextMenu(
  contents: WebContents,
  providerId: string,
  params: Electron.ContextMenuParams
): Promise<Menu> {
  const items: MenuItemConstructorOptions[] = [];
  if (params.linkURL && isNavigableUrl(params.linkURL)) {
    items.push(
      {
        label: 'Open link',
        click: () => void contents.loadURL(params.linkURL).catch(() => undefined)
      },
      {
        label: 'Open link in browser',
        click: () => void shell.openExternal(params.linkURL)
      },
      { label: 'Copy link address', click: () => void clipboard.writeText(params.linkURL) },
      { type: 'separator' }
    );
  }
  if (params.mediaType === 'image' && params.srcURL) {
    items.push(
      {
        label: 'Save image',
        click: () => contents.downloadURL(params.srcURL)
      },
      {
        label: 'Copy image',
        click: () => contents.copyImageAt(params.x, params.y)
      },
      { type: 'separator' }
    );
  }
  if (params.isEditable) {
    // Paste is only offered in editable fields, and only enabled when
    // the clipboard actually has something (text, image or files).
    const hasClipboardContent = (
      await Promise.all(
        ['text/plain', 'text/html', 'image/png', 'text/uri-list'].map((mimetype) =>
          clipboard.has(mimetype).catch(() => false)
        )
      )
    ).some(Boolean);
    items.push(
      { role: 'undo' },
      { role: 'redo' },
      { type: 'separator' },
      { role: 'cut' },
      { role: 'copy' },
      { role: 'paste', enabled: hasClipboardContent },
      { role: 'pasteAndMatchStyle', enabled: hasClipboardContent },
      { role: 'selectAll' },
      { type: 'separator' }
    );
  } else if (params.selectionText) {
    items.push(
      { role: 'copy' },
      {
        label: 'Search the web',
        click: () => {
          const url = normalizeAddressInput(params.selectionText);
          if (url) void contents.loadURL(url).catch(() => undefined);
        }
      },
      { type: 'separator' }
    );
  }
  items.push(
    {
      label: 'Back',
      enabled: contents.navigationHistory.canGoBack(),
      click: () => contents.navigationHistory.goBack()
    },
    {
      label: 'Forward',
      enabled: contents.navigationHistory.canGoForward(),
      click: () => contents.navigationHistory.goForward()
    },
    { label: 'Reload', click: () => contents.reload() },
    { type: 'separator' },
    {
      label: 'Zoom in',
      click: () => applyZoom(providerId, stepZoom(settings.zoomByProvider[providerId] ?? 1, 1))
    },
    {
      label: 'Zoom out',
      click: () => applyZoom(providerId, stepZoom(settings.zoomByProvider[providerId] ?? 1, -1))
    },
    { label: 'Reset zoom', click: () => applyZoom(providerId, 1) },
    { type: 'separator' },
    { label: 'Print…', click: () => contents.print() },
    {
      label: 'Save page as…',
      click: () => void savePageAs(contents).catch(() => undefined)
    },
    {
      label: 'Copy page address',
      click: () => void clipboard.writeText(contents.getURL())
    }
  );
  return Menu.buildFromTemplate(items);
}

/**
 * Normal-browser behaviour for a provider view or one of its popups:
 * navigation policy, OAuth-capable popups, external protocols,
 * shortcuts, context menu, fullscreen and find-in-page reporting.
 */
function attachBrowserBehaviour(contents: WebContents, providerId: string, isPopup: boolean): void {
  contents.setAudioMuted(false);
  contents.on('select-bluetooth-device', (event, _devices, callback) => {
    event.preventDefault();
    callback('');
  });

  contents.setWindowOpenHandler(({ url }) => {
    if (isNavigableUrl(url)) {
      // Allow a real popup window (OAuth/sign-in flows need
      // window.opener) in the same persistent provider session.
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          width: 560,
          height: 720,
          autoHideMenuBar: true,
          backgroundColor: '#ffffff',
          webPreferences: {
            session: contents.session,
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
            devTools: false,
            autoplayPolicy: 'no-user-gesture-required',
            backgroundThrottling: false
          }
        }
      };
    }
    const external = externalUrlToOpen(url);
    if (external) void shell.openExternal(external);
    return { action: 'deny' };
  });
  contents.on('did-create-window', (popup) => {
    attachBrowserBehaviour(popup.webContents, providerId, true);
  });

  const guardNavigation = (event: Electron.Event, url: string): void => {
    if (isNavigableUrl(url) || url === 'about:blank') return;
    event.preventDefault();
    const external = externalUrlToOpen(url);
    if (external) void shell.openExternal(external);
  };
  contents.on('will-navigate', guardNavigation);
  contents.on('will-redirect', guardNavigation);

  contents.on('before-input-event', (event, input) => {
    const action = shortcutAction(input);
    if (!action) return;
    // Escape only stops loading / closes find; let pages use it otherwise.
    if (action === 'stop' && !contents.isLoading() && isPopup) return;
    event.preventDefault();
    runShortcut(action, contents, providerId, isPopup);
  });

  contents.on('context-menu', (_event, params) => {
    void buildContextMenu(contents, providerId, params).then((menu) =>
      menu.popup({
        window: BrowserWindow.fromWebContents(contents) ?? mainWindow ?? undefined
      })
    );
  });

  contents.on('enter-html-full-screen', () => mainWindow?.setFullScreen(true));
  contents.on('leave-html-full-screen', () => mainWindow?.setFullScreen(false));
  contents.on('found-in-page', (_event, result) => {
    if (!isPopup) {
      sendToRenderer('find-result', {
        activeMatchOrdinal: result.activeMatchOrdinal,
        matches: result.matches
      });
    }
  });
}

function ensureProviderView(provider: Provider): WebContentsView {
  const existing = providerViews.get(provider.id);
  if (existing) {
    if (mainWindow && !mainWindow.contentView.children.includes(existing)) {
      mainWindow.contentView.addChildView(existing);
    }
    return existing;
  }
  hibernatedProviderIds.delete(provider.id);

  const view = new WebContentsView({
    webPreferences: {
      session: providerSession(provider.id),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: false,
      // Voice replies start playing after an async connect, not inside
      // the click that started the call, so playback must not wait for
      // a fresh user gesture. And a provider view must never be
      // background-throttled (hidden views hibernate instead), or
      // Chromium can pause its timers/media and a call goes silent.
      autoplayPolicy: 'no-user-gesture-required',
      backgroundThrottling: false
    }
  });
  const contents = view.webContents;
  contents.setUserAgent(app.userAgentFallback.replace(/\sElectron\/[^\s]+/, ''));
  attachBrowserBehaviour(contents, provider.id, false);
  contents.setZoomFactor(clampZoom(settings.zoomByProvider[provider.id] ?? 1));

  contents.on('did-start-loading', () => emitProviderState(provider.id));
  contents.on('did-stop-loading', () => emitProviderState(provider.id));
  contents.on('did-navigate', () => emitProviderState(provider.id));
  contents.on('did-navigate-in-page', () => emitProviderState(provider.id));
  contents.on('page-title-updated', () => emitProviderState(provider.id));
  contents.on('did-fail-load', (_event, code, description, _validatedURL, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      emitProviderState(provider.id, `${description} (${code})`);
    }
  });
  contents.on('render-process-gone', (_event, details) => {
    emitProviderState(provider.id, `The page crashed (${details.reason}). Reload to try again.`);
  });

  providerViews.set(provider.id, view);
  providerLastUsedAt.set(provider.id, Date.now());
  if (mainWindow) mainWindow.contentView.addChildView(view);
  const startUrl = providerLastUrl.get(provider.id);
  void contents.loadURL(isNavigableUrl(startUrl) ? startUrl : provider.url).catch((error: unknown) => {
    emitProviderState(provider.id, error instanceof Error ? error.message : 'The website could not be loaded.');
  });
  return view;
}

function appState(): {
  providers: Provider[];
  theme: AppSettings['theme'];
  glass: AppSettings['glass'];
  activeProviderId: string;
  hibernateAfterMinutes: HibernateMinutes;
  hibernatedProviderIds: string[];
  loadedProviderIds: string[];
} {
  return {
    providers: settings.providers,
    theme: settings.theme,
    glass: settings.glass,
    activeProviderId,
    hibernateAfterMinutes: settings.hibernateAfterMinutes,
    hibernatedProviderIds: [...hibernatedProviderIds],
    loadedProviderIds: [...providerViews.keys()]
  };
}

function sendMainWindowState(): void {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  mainWindow.webContents.send('app-state', appState());
}


function activateProvider(providerId: string): void {
  const provider = settings.providers.find((item) => item.id === providerId);
  if (!provider) return;
  const previousProviderId = activeProviderId;
  if (previousProviderId && previousProviderId !== providerId) {
    providerViews.get(previousProviderId)?.setVisible(false);
    providerLastUsedAt.set(previousProviderId, Date.now());
  }
  activeProviderId = providerId;
  settings.activeProviderId = providerId;
  clearHibernateTimer(providerId);
  providerLastUsedAt.set(providerId, Date.now());
  const view = ensureProviderView(provider);
  view.webContents.setAudioMuted(false);
  view.setVisible(!settingsViewOpen);
  if (previousProviderId && previousProviderId !== providerId) {
    scheduleHibernation(previousProviderId);
  }
  saveSettings();
  emitProviderState(providerId);
  sendMainWindowState();
}

function registerIpcHandlers(): void {
  ipcMain.handle('get-app-state', (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    return appState();
  });

  ipcMain.handle('switch-provider', (event, providerId: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof providerId !== 'string') throw new Error('Invalid provider.');
    if (!settings.providers.some((item) => item.id === providerId)) throw new Error('Provider not found.');
    activateProvider(providerId);
  });

  ipcMain.handle('set-hibernate-after', (event, minutes: unknown) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    settings.hibernateAfterMinutes = normalizeHibernateMinutes(minutes);
    saveSettings();
    scheduleAllHibernation();
    sendMainWindowState();
  });

  ipcMain.handle('hibernate-provider', (event, providerId: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof providerId !== 'string') {
      throw new Error('Invalid provider.');
    }
    if (providerId === activeProviderId) throw new Error('The website you are viewing cannot hibernate.');
    return hibernateProvider(providerId);
  });

  ipcMain.handle('add-provider', (event, input: unknown) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    const provider = normalizeProvider(input);
    if (settings.providers.some((item) => item.id === provider.id)) throw new Error('Provider already exists.');
    settings.providers.push(provider);
    saveSettings();
    sendMainWindowState();
    return provider;
  });

  ipcMain.handle('update-provider', (event, input: unknown) => {
    if (!isTrustedRenderer(event.sender) || !input || typeof input !== 'object') {
      throw new Error('Invalid provider.');
    }
    const candidate = input as { id?: unknown };
    if (typeof candidate.id !== 'string') throw new Error('Invalid provider.');
    const index = settings.providers.findIndex((provider) => provider.id === candidate.id);
    if (index < 0) throw new Error('Provider not found.');
    const updated = normalizeProvider(input, candidate.id);
    settings.providers[index] = updated;
    const view = providerViews.get(updated.id);
    if (!view) providerLastUrl.set(updated.id, updated.url);
    if (view && view.webContents.getURL() !== updated.url) {
      void view.webContents.loadURL(updated.url).catch((error: unknown) => {
        emitProviderState(updated.id, error instanceof Error ? error.message : 'The website could not be loaded.');
      });
    }
    saveSettings();
    sendMainWindowState();
    return updated;
  });

  ipcMain.handle('remove-provider', async (event, providerId: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof providerId !== 'string') throw new Error('Invalid provider.');
    const index = settings.providers.findIndex((provider) => provider.id === providerId);
    if (index < 0) throw new Error('Provider not found.');
    const storedSession = providerSession(providerId);
    await storedSession.clearStorageData();
    await storedSession.clearCache();
    providerSessions.delete(providerId);
    clearHibernateTimer(providerId);
    hibernatedProviderIds.delete(providerId);
    providerLastUsedAt.delete(providerId);
    providerLastUrl.delete(providerId);
    const view = providerViews.get(providerId);
    if (view) {
      mainWindow?.contentView.removeChildView(view);
      view.webContents.close();
      providerViews.delete(providerId);
    }
    settings.providers.splice(index, 1);
    if (activeProviderId === providerId) {
      activeProviderId = settings.providers[0]?.id ?? '';
    }
    saveSettings();
    sendMainWindowState();
    return settings.providers;
  });

  ipcMain.handle('open-external', async (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    const provider = settings.providers.find((item) => item.id === activeProviderId);
    if (!provider) throw new Error('No provider is selected.');
    const currentUrl = providerViews.get(provider.id)?.webContents.getURL();
    await shell.openExternal(isNavigableUrl(currentUrl) ? currentUrl : provider.url);
  });

  ipcMain.handle('refresh-provider', (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    providerViews.get(activeProviderId)?.webContents.reload();
  });

  ipcMain.handle('navigate-provider', (event, direction: unknown) => {
    if (!isTrustedRenderer(event.sender) || (direction !== 'back' && direction !== 'forward')) {
      throw new Error('Invalid navigation request.');
    }
    const contents = providerViews.get(activeProviderId)?.webContents;
    if (direction === 'back' && contents?.navigationHistory.canGoBack()) contents.navigationHistory.goBack();
    if (direction === 'forward' && contents?.navigationHistory.canGoForward()) contents.navigationHistory.goForward();
  });

  ipcMain.handle('set-view-bounds', (event, bounds: Partial<Rectangle>) => {
    if (!isTrustedRenderer(event.sender) || !bounds || typeof bounds !== 'object') return;
    const view = providerViews.get(activeProviderId);
    if (!view) return;
    const values = [bounds.x, bounds.y, bounds.width, bounds.height];
    if (values.some((value) => typeof value !== 'number' || !Number.isFinite(value))) return;
    const [x, y, width, height] = values as number[];
    view.setBounds({
      x: Math.max(0, Math.round(x)),
      y: Math.max(0, Math.round(y)),
      width: Math.max(0, Math.round(width)),
      height: Math.max(0, Math.round(height))
    });
  });

  ipcMain.handle('set-glass', (event, glass: unknown) => {
    if (!isTrustedRenderer(event.sender) || (glass !== 'liquid' && glass !== 'solid')) {
      throw new Error('Invalid appearance setting.');
    }
    settings.glass = glass;
    saveSettings();
    sendMainWindowState();
  });

  ipcMain.handle('navigate-to', async (event, input: unknown) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    const url = normalizeAddressInput(input);
    const contents = activeContents();
    if (!url || !contents) throw new Error('Enter a website address or search.');
    await contents.loadURL(url).catch((error: unknown) => {
      emitProviderState(
        activeProviderId,
        error instanceof Error ? error.message : 'The website could not be loaded.'
      );
    });
  });

  ipcMain.handle('stop-loading', (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    activeContents()?.stop();
  });

  ipcMain.handle('find-in-page', (event, text: unknown, forward: unknown, findNext: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof text !== 'string') return;
    const contents = activeContents();
    if (!contents) return;
    if (!text) {
      contents.stopFindInPage('clearSelection');
      return;
    }
    contents.findInPage(text, { forward: forward !== false, findNext: findNext === true });
  });

  ipcMain.handle('stop-find', (event) => {
    if (!isTrustedRenderer(event.sender)) return;
    activeContents()?.stopFindInPage('clearSelection');
  });

  ipcMain.handle('set-zoom', (event, direction: unknown) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    if (direction === 'in') {
      return applyZoom(activeProviderId, stepZoom(settings.zoomByProvider[activeProviderId] ?? 1, 1));
    }
    if (direction === 'out') {
      return applyZoom(activeProviderId, stepZoom(settings.zoomByProvider[activeProviderId] ?? 1, -1));
    }
    return applyZoom(activeProviderId, 1);
  });

  ipcMain.handle('print-page', (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    activeContents()?.print();
  });

  ipcMain.handle('show-download', (event, id: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof id !== 'number') return;
    const download = downloads.get(id);
    if (download) shell.showItemInFolder(download.savePath);
  });

  ipcMain.handle('open-download', async (event, id: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof id !== 'number') return;
    const download = downloads.get(id);
    if (download) await shell.openPath(download.savePath);
  });

  ipcMain.handle('set-theme', (event, theme: unknown) => {
    if (!isTrustedRenderer(event.sender) || (theme !== 'dark' && theme !== 'light' && theme !== 'system')) {
      throw new Error('Invalid theme.');
    }
    settings.theme = theme;
    saveSettings();
    sendMainWindowState();
  });

  ipcMain.handle('set-settings-open', (event, isOpen: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof isOpen !== 'boolean') {
      throw new Error('Invalid settings visibility.');
    }
    settingsViewOpen = isOpen;
    providerViews.get(activeProviderId)?.setVisible(!settingsViewOpen);
  });

  ipcMain.handle('clear-provider-session', async (event, providerId: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof providerId !== 'string' ||
      !settings.providers.some((provider) => provider.id === providerId)) {
      throw new Error('Invalid provider.');
    }
    const storedSession = providerSession(providerId);
    await storedSession.clearStorageData();
    await storedSession.clearCache();
    const view = providerViews.get(providerId);
    if (view) {
      await view.webContents.reload();
    } else {
      const provider = settings.providers.find((item) => item.id === providerId);
      if (provider) providerLastUrl.set(providerId, provider.url);
    }
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: 850,
    minHeight: 600,
    title: 'Nexus AI',
    icon: path.join(__dirname, '../../build/icon.png'),
    backgroundColor: '#0b0e14',
    autoHideMenuBar: process.platform !== 'darwin',
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  // Re-attach surviving provider views (e.g. macOS reopen after close).
  for (const [providerId, view] of providerViews) {
    mainWindow.contentView.addChildView(view);
    view.setVisible(providerId === activeProviderId && !settingsViewOpen);
  }
  // Browser shortcuts while focus is in the shell (address bar, sidebar)
  // rather than in the provider page.
  mainWindow.webContents.on('before-input-event', (event, input) => {
    const contents = activeContents();
    if (!contents) return;
    const action = shortcutAction(input);
    if (!action || action === 'stop' || action === 'address' || action === 'find') return;
    event.preventDefault();
    runShortcut(action, contents, activeProviderId, false);
  });
  void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.on('resize', () => {
    if (activeProviderId) emitProviderState(activeProviderId);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (process.platform === 'win32') app.setAppUserModelId('com.nexusai.app');

// Belt and braces with the per-view autoplayPolicy: Chromium's global
// autoplay policy must also let voice-call audio start without a fresh
// user gesture. Must be appended before the app is ready.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
}

// Never silently bypass a bad certificate: refuse the load and tell the
// user in the error banner instead of showing a blank page.
app.on('certificate-error', (event, webContents, url, error, _certificate, callback) => {
  event.preventDefault();
  callback(false);
  const providerId = [...providerViews.entries()].find(
    ([, view]) => view.webContents === webContents
  )?.[0];
  const message = `The site's security certificate could not be verified (${error}) for ${url}. Nexus AI did not load it.`;
  if (providerId) emitProviderState(providerId, message);
  else sendToRenderer('browser-toast', message);
});

// HTTP basic-auth prompts have no native Electron dialog; surface that
// plainly instead of hanging on a blank page.
app.on('login', (event, _webContents, _request, authInfo, callback) => {
  event.preventDefault();
  callback();
  sendToRenderer(
    'browser-toast',
    `${authInfo.host} asked for a username and password, which Nexus AI cannot enter yet. Open it in your browser to sign in.`
  );
});

app.whenReady().then(() => {
  if (!gotSingleInstanceLock) return;
  if (process.platform === 'darwin') {
    Menu.setApplicationMenu(Menu.buildFromTemplate([
      { role: 'appMenu' },
      { role: 'editMenu' },
      { role: 'viewMenu' },
      { role: 'windowMenu' }
    ]));
  } else {
    Menu.setApplicationMenu(null);
  }
  // The app's own renderer is local UI and needs no web permissions;
  // provider websites run in their own sessions (see
  // configureProviderSession). Deny everything here rather than
  // inheriting Electron's grant-everything default.
  session.defaultSession.setPermissionRequestHandler((_webContents, _permission, callback) =>
    callback(false)
  );
  session.defaultSession.setPermissionCheckHandler(() => false);
  session.defaultSession.setDevicePermissionHandler(() => false);
  settings = loadSettings();
  activeProviderId = settings.providers.some((provider) => provider.id === settings.activeProviderId)
    ? settings.activeProviderId
    : settings.providers[0]?.id ?? '';
  registerIpcHandlers();
  createWindow();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
