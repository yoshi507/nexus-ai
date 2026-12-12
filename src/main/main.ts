import {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  shell,
  session,
  WebContentsView,
  type Rectangle,
  type Session
} from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import { defaultProviders, isValidUrl, normalizeProvider, type Provider } from './providers';
import {
  defaultHibernateMinutes,
  msUntilHibernate,
  normalizeHibernateMinutes,
  type HibernateMinutes
} from './hibernation';

type AppSettings = {
  providers: Provider[];
  theme: 'dark' | 'light' | 'system';
  activeProviderId: string;
  hibernateAfterMinutes: HibernateMinutes;
};

type ProviderState = {
  providerId: string;
  loading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  url: string;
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
          hibernateAfterMinutes: normalizeHibernateMinutes(saved.hibernateAfterMinutes)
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
    activeProviderId: 'chatgpt',
    hibernateAfterMinutes: defaultHibernateMinutes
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
    ...(error ? { error } : {})
  };
  mainWindow.webContents.send('provider-state', state);
}

function providerSession(providerId: string): Session {
  const existing = providerSessions.get(providerId);
  if (existing) return existing;
  const providerSession = session.fromPartition(`persist:nexus-${providerId}`);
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
  if (isValidUrl(currentUrl)) providerLastUrl.set(providerId, currentUrl);
  mainWindow?.contentView.removeChildView(view);
  view.webContents.close();
  providerViews.delete(providerId);
  hibernatedProviderIds.add(providerId);
  emitProviderState(providerId);
  sendMainWindowState();
  return true;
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
      devTools: false
    }
  });
  const contents = view.webContents;
  contents.setUserAgent(app.userAgentFallback.replace(/\sElectron\/[^\s]+/, ''));

  contents.setWindowOpenHandler(({ url }) => {
    if (isValidUrl(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    if (!isValidUrl(url)) event.preventDefault();
  });
  contents.on('did-start-loading', () => emitProviderState(provider.id));
  contents.on('did-stop-loading', () => emitProviderState(provider.id));
  contents.on('did-navigate', () => emitProviderState(provider.id));
  contents.on('did-navigate-in-page', () => emitProviderState(provider.id));
  contents.on('did-fail-load', (_event, code, description, _validatedURL, isMainFrame) => {
    if (isMainFrame && code !== -3) {
      emitProviderState(provider.id, `${description} (${code})`);
    }
  });

  providerViews.set(provider.id, view);
  providerLastUsedAt.set(provider.id, Date.now());
  if (mainWindow) mainWindow.contentView.addChildView(view);
  const startUrl = providerLastUrl.get(provider.id);
  void contents.loadURL(isValidUrl(startUrl) ? startUrl : provider.url).catch((error: unknown) => {
    emitProviderState(provider.id, error instanceof Error ? error.message : 'The website could not be loaded.');
  });
  return view;
}

function appState(): {
  providers: Provider[];
  theme: AppSettings['theme'];
  activeProviderId: string;
  hibernateAfterMinutes: HibernateMinutes;
  hibernatedProviderIds: string[];
  loadedProviderIds: string[];
} {
  return {
    providers: settings.providers,
    theme: settings.theme,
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

function registerIpcHandlers(): void {
  ipcMain.handle('get-app-state', (event) => {
    if (!isTrustedRenderer(event.sender)) throw new Error('Unauthorized request.');
    return appState();
  });

  ipcMain.handle('switch-provider', (event, providerId: unknown) => {
    if (!isTrustedRenderer(event.sender) || typeof providerId !== 'string') throw new Error('Invalid provider.');
    const provider = settings.providers.find((item) => item.id === providerId);
    if (!provider) throw new Error('Provider not found.');
    const previousProviderId = activeProviderId;
    if (previousProviderId && previousProviderId !== providerId) {
      providerViews.get(previousProviderId)?.setVisible(false);
      providerLastUsedAt.set(previousProviderId, Date.now());
    }
    activeProviderId = providerId;
    clearHibernateTimer(providerId);
    providerLastUsedAt.set(providerId, Date.now());
    const view = ensureProviderView(provider);
    view.setVisible(!settingsViewOpen);
    if (previousProviderId && previousProviderId !== providerId) {
      scheduleHibernation(previousProviderId);
    }
    saveSettings();
    emitProviderState(providerId);
    sendMainWindowState();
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
    await shell.openExternal(isValidUrl(currentUrl) ? currentUrl : provider.url);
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
  void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
  mainWindow.on('resize', () => {
    if (activeProviderId) emitProviderState(activeProviderId);
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

if (process.platform === 'win32') app.setAppUserModelId('com.nexusai.app');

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
