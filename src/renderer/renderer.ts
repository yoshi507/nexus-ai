type Provider = { id: string; name: string; url: string };
type Theme = 'dark' | 'light' | 'system';
type Glass = 'liquid' | 'solid';
type AppState = {
  providers: Provider[];
  theme: Theme;
  glass: Glass;
  activeProviderId: string;
  hibernateAfterMinutes: number;
  hibernatedProviderIds: string[];
  loadedProviderIds: string[];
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
type DownloadState = {
  id: number;
  filename: string;
  receivedBytes: number;
  totalBytes: number;
  state: 'progressing' | 'completed' | 'cancelled' | 'interrupted';
  savePath: string;
};

interface Window {
  nexus: {
    getAppState: () => Promise<AppState>;
    switchProvider: (providerId: string) => Promise<void>;
    addProvider: (provider: { name: string; url: string }) => Promise<Provider>;
    updateProvider: (provider: Provider) => Promise<Provider>;
    removeProvider: (providerId: string) => Promise<Provider[]>;
    openExternal: () => Promise<void>;
    refreshProvider: () => Promise<void>;
    stopLoading: () => Promise<void>;
    navigateTo: (input: string) => Promise<void>;
    findInPage: (text: string, forward: boolean, findNext: boolean) => Promise<void>;
    stopFind: () => Promise<void>;
    setZoom: (direction: 'in' | 'out' | 'reset') => Promise<number>;
    printPage: () => Promise<void>;
    showDownload: (id: number) => Promise<void>;
    openDownload: (id: number) => Promise<void>;
    navigateProvider: (direction: 'back' | 'forward') => Promise<void>;
    setViewBounds: (bounds: { x: number; y: number; width: number; height: number }) => Promise<void>;
    setTheme: (theme: Theme) => Promise<void>;
    setGlass: (glass: Glass) => Promise<void>;
    setHibernateAfter: (minutes: number) => Promise<void>;
    hibernateProvider: (providerId: string) => Promise<boolean>;
    setSettingsOpen: (isOpen: boolean) => Promise<void>;
    clearProviderSession: (providerId: string) => Promise<void>;
    onAppState: (callback: (state: AppState) => void) => () => void;
    onProviderState: (callback: (state: ProviderState) => void) => () => void;
    onDownloadState: (callback: (downloads: DownloadState[]) => void) => () => void;
    onBrowserCommand: (callback: (command: string) => void) => () => void;
    onBrowserToast: (callback: (message: string) => void) => () => void;
    onFindResult: (
      callback: (result: { activeMatchOrdinal: number; matches: number }) => void
    ) => () => void;
  }
}

const byId = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing interface element: ${id}`);
  return element as T;
};

let providers: Provider[] = [];
let currentProviderId = '';
let hibernatedProviderIds = new Set<string>();
let loadedProviderIds = new Set<string>();
let editingProviderId: string | null = null;

const providerIcons: Record<string, string> = {
  chatgpt: '✳',
  grok: '𝕏',
  gemini: '✦',
  claude: '✳',
  perplexity: '⌕',
  copilot: '◉'
};

function showToast(message: string, isError = false): void {
  const toast = byId('toast');
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  window.setTimeout(() => toast.classList.remove('visible'), 4200);
}

function applyTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme;
  byId<HTMLSelectElement>('theme-select').value = theme;
}

function applyGlass(glass: Glass): void {
  document.documentElement.dataset.glass = glass;
  byId<HTMLSelectElement>('glass-select').value = glass;
}

let isLoading = false;

function openFind(): void {
  byId('find-bar').classList.add('visible');
  const input = byId<HTMLInputElement>('find-input');
  input.focus();
  input.select();
  updateViewBounds();
}

function closeFind(): void {
  byId('find-bar').classList.remove('visible');
  byId('find-count').textContent = '';
  void window.nexus.stopFind();
  updateViewBounds();
}

function runFind(forward: boolean, findNext: boolean): void {
  const text = byId<HTMLInputElement>('find-input').value;
  void window.nexus.findInPage(text, forward, findNext);
}

function drawDownloads(downloads: DownloadState[]): void {
  const bar = byId('download-bar');
  bar.replaceChildren();
  bar.classList.toggle('visible', downloads.length > 0);
  for (const download of downloads) {
    const item = document.createElement('span');
    item.className = 'download-item';
    const percent =
      download.totalBytes > 0
        ? Math.min(100, Math.round((download.receivedBytes / download.totalBytes) * 100))
        : 0;
    const label = document.createElement('span');
    label.textContent =
      download.state === 'completed'
        ? `⬇ ${download.filename} — done`
        : download.state === 'progressing'
          ? `⬇ ${download.filename} — ${percent}%`
          : `⬇ ${download.filename} — ${download.state}`;
    item.append(label);
    if (download.state === 'progressing') {
      const track = document.createElement('span');
      track.className = 'download-progress';
      const fill = document.createElement('i');
      fill.style.width = `${percent}%`;
      track.append(fill);
      item.append(track);
    }
    if (download.state === 'completed') {
      const open = document.createElement('button');
      open.type = 'button';
      open.textContent = 'Open';
      open.addEventListener('click', () => void window.nexus.openDownload(download.id));
      const folder = document.createElement('button');
      folder.type = 'button';
      folder.textContent = 'Show in folder';
      folder.addEventListener('click', () => void window.nexus.showDownload(download.id));
      item.append(open, folder);
    }
    bar.append(item);
  }
  updateViewBounds();
}

function drawProviders(): void {
  const list = byId('providers-list');
  list.replaceChildren();
  for (const provider of providers) {
    const button = document.createElement('button');
    const hibernated = hibernatedProviderIds.has(provider.id);
    button.className = `provider-item${provider.id === currentProviderId ? ' active' : ''}${hibernated ? ' hibernated' : ''}`;
    button.type = 'button';
    button.title = hibernated ? `${provider.url} (hibernated — reloads when opened)` : provider.url;
    button.setAttribute('aria-current', provider.id === currentProviderId ? 'page' : 'false');

    const icon = document.createElement('span');
    icon.className = 'provider-icon';
    icon.textContent = providerIcons[provider.id] ?? provider.name.trim().charAt(0).toUpperCase();
    const name = document.createElement('span');
    name.className = 'provider-name';
    name.textContent = provider.name;
    button.append(icon, name);
    if (hibernated) {
      const moon = document.createElement('span');
      moon.className = 'provider-hibernated';
      moon.textContent = '☾';
      moon.setAttribute('aria-label', 'hibernated');
      button.append(moon);
    }
    button.addEventListener('click', () => void activateProvider(provider.id));
    list.append(button);
  }
  list.querySelector('.provider-item.active')?.scrollIntoView({ block: 'nearest' });
  const selected = providers.find((provider) => provider.id === currentProviderId);
  byId('current-provider-name').textContent = selected?.name ?? 'Choose a website';
  byId('empty-state').classList.toggle('visible', providers.length === 0);
  byId('provider-actions').classList.toggle('hidden', providers.length === 0);
  drawManagedProviders();
}

async function activateProvider(providerId: string): Promise<void> {
  if (!providers.some((provider) => provider.id === providerId)) return;
  currentProviderId = providerId;
  drawProviders();
  byId('site-error').classList.remove('visible');
  byId('loading-indicator').classList.add('visible');
  try {
    await window.nexus.switchProvider(providerId);
    updateViewBounds();
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Unable to open this provider.', true);
  }
}

function drawManagedProviders(): void {
  const list = byId('managed-providers-list');
  list.replaceChildren();
  for (const provider of providers) {
    const row = document.createElement('div');
    row.className = 'managed-provider';
    const details = document.createElement('div');
    details.className = 'managed-provider-details';
    const name = document.createElement('strong');
    name.textContent = provider.name;
    const url = document.createElement('span');
    url.textContent = provider.url;
    const status = document.createElement('span');
    status.className = 'managed-provider-status';
    status.textContent = provider.id === currentProviderId
      ? 'Open now'
      : hibernatedProviderIds.has(provider.id)
        ? 'Hibernated — sign-in saved, reloads when opened'
        : loadedProviderIds.has(provider.id)
          ? 'Loaded in background'
          : 'Not loaded yet';
    details.append(name, url, status);

    const actions = document.createElement('div');
    actions.className = 'managed-actions';
    const edit = document.createElement('button');
    edit.className = 'icon-button';
    edit.type = 'button';
    edit.title = `Edit ${provider.name}`;
    edit.setAttribute('aria-label', `Edit ${provider.name}`);
    edit.textContent = 'Edit';
    edit.addEventListener('click', () => openProviderForm(provider));
    const clear = document.createElement('button');
    clear.className = 'icon-button';
    clear.type = 'button';
    clear.title = `Clear ${provider.name} session`;
    clear.setAttribute('aria-label', `Clear ${provider.name} session`);
    clear.textContent = 'Sign out';
    clear.addEventListener('click', () => void clearSession(provider));
    const hibernate = document.createElement('button');
    hibernate.className = 'icon-button';
    hibernate.type = 'button';
    hibernate.title = `Hibernate ${provider.name} now to free memory`;
    hibernate.setAttribute('aria-label', `Hibernate ${provider.name} now`);
    hibernate.textContent = 'Hibernate';
    hibernate.disabled = provider.id === currentProviderId || !loadedProviderIds.has(provider.id);
    hibernate.addEventListener('click', () => void hibernateProvider(provider));
    const remove = document.createElement('button');
    remove.className = 'icon-button danger-text';
    remove.type = 'button';
    remove.title = `Remove ${provider.name}`;
    remove.setAttribute('aria-label', `Remove ${provider.name}`);
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => void removeProvider(provider));
    actions.append(edit, hibernate, clear, remove);
    row.append(details, actions);
    list.append(row);
  }
}

async function clearSession(provider: Provider): Promise<void> {
  if (!window.confirm(`Sign out of ${provider.name} on this device? Its saved website data will be cleared.`)) return;
  try {
    await window.nexus.clearProviderSession(provider.id);
    showToast(`${provider.name} session cleared.`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not clear this website session.', true);
  }
}

async function hibernateProvider(provider: Provider): Promise<void> {
  try {
    const done = await window.nexus.hibernateProvider(provider.id);
    showToast(done ? `${provider.name} hibernated. Its sign-in is saved.` : `${provider.name} is not loaded.`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not hibernate this website.', true);
  }
}

async function removeProvider(provider: Provider): Promise<void> {
  if (!window.confirm(`Remove ${provider.name} and clear its saved sign-in and website data?`)) return;
  try {
    providers = await window.nexus.removeProvider(provider.id);
    if (provider.id === currentProviderId) {
      currentProviderId = providers[0]?.id ?? '';
      if (currentProviderId) await window.nexus.switchProvider(currentProviderId);
    }
    drawProviders();
    updateViewBounds();
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not remove this provider.', true);
  }
}

function openProviderForm(provider?: Provider): void {
  editingProviderId = provider?.id ?? null;
  byId('provider-form-title').textContent = provider ? 'Edit website' : 'Add website';
  byId<HTMLInputElement>('provider-name').value = provider?.name ?? '';
  byId<HTMLInputElement>('provider-url').value = provider?.url ?? '';
  byId('settings-view').classList.add('hidden');
  byId('provider-form-view').classList.remove('hidden');
  byId('provider-name').focus();
}

function closeProviderForm(): void {
  byId('provider-form-view').classList.add('hidden');
  byId('settings-view').classList.remove('hidden');
  editingProviderId = null;
}

function updateViewBounds(): void {
  const rect = byId('web-content').getBoundingClientRect();
  void window.nexus.setViewBounds({
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height
  });
}

function showProviderState(state: ProviderState): void {
  if (state.providerId !== currentProviderId) return;
  isLoading = state.loading;
  byId('loading-indicator').classList.toggle('visible', state.loading);
  byId('back-button').toggleAttribute('disabled', !state.canGoBack);
  byId('forward-button').toggleAttribute('disabled', !state.canGoForward);
  byId('refresh-button').title = state.loading ? 'Stop loading' : 'Refresh website';
  byId('zoom-reset-button').textContent = `${Math.round((state.zoom || 1) * 100)}%`;
  if (state.url) {
    const address = byId<HTMLInputElement>('address-input');
    if (document.activeElement !== address) address.value = state.url;
    try {
      const parsed = new URL(state.url);
      byId('site-address').textContent = parsed.hostname;
      byId('address-lock').textContent = parsed.protocol === 'https:' ? '🔒' : '⚠';
      byId('address-lock').title =
        parsed.protocol === 'https:' ? 'Secure connection' : 'Not secure (HTTP)';
    } catch {
      byId('site-address').textContent = '';
    }
  }
  if (state.error) {
    byId('site-error-message').textContent =
      `This website could not be loaded: ${state.error}. Check your internet connection, or open the site in your browser.`;
    byId('site-error').classList.add('visible');
    byId('loading-indicator').classList.remove('visible');
  } else {
    byId('site-error').classList.remove('visible');
  }
}

function setSettingsOpen(isOpen: boolean): void {
  byId('settings-modal').classList.toggle('visible', isOpen);
  void window.nexus.setSettingsOpen(isOpen).catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : 'Could not change settings visibility.', true));
}

byId('settings-button').addEventListener('click', () => {
  setSettingsOpen(true);
  byId('settings-view').classList.remove('hidden');
  byId('provider-form-view').classList.add('hidden');
  drawManagedProviders();
});
byId('close-settings').addEventListener('click', () => setSettingsOpen(false));
byId('close-settings-form').addEventListener('click', () => {
  closeProviderForm();
  setSettingsOpen(false);
});
byId('settings-modal').addEventListener('click', (event) => {
  if (event.target === byId('settings-modal')) setSettingsOpen(false);
});
byId('add-provider-button').addEventListener('click', () => {
  setSettingsOpen(true);
  openProviderForm();
});
byId('provider-form-cancel').addEventListener('click', closeProviderForm);
byId<HTMLFormElement>('provider-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const isEditing = editingProviderId !== null;
  const name = byId<HTMLInputElement>('provider-name').value.trim();
  const url = byId<HTMLInputElement>('provider-url').value.trim();
  try {
    if (editingProviderId) {
      const updated = await window.nexus.updateProvider({ id: editingProviderId, name, url });
      providers = providers.map((provider) => provider.id === updated.id ? updated : provider);
    } else {
      const added = await window.nexus.addProvider({ name, url });
      providers = [...providers, added];
      await activateProvider(added.id);
      setSettingsOpen(false);
    }
    drawProviders();
    closeProviderForm();
    showToast(isEditing ? 'Website updated.' : 'Website added.');
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not save this website.', true);
  }
});
byId<HTMLSelectElement>('theme-select').addEventListener('change', async (event) => {
  const theme = (event.currentTarget as HTMLSelectElement).value as Theme;
  try {
    await window.nexus.setTheme(theme);
    applyTheme(theme);
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not save the theme.', true);
  }
});
byId<HTMLSelectElement>('hibernate-select').addEventListener('change', async (event) => {
  const minutes = Number((event.currentTarget as HTMLSelectElement).value);
  try {
    await window.nexus.setHibernateAfter(minutes);
    showToast(minutes === 0
      ? 'Websites will stay loaded in the background.'
      : `Hidden websites will hibernate after ${minutes} minute${minutes === 1 ? '' : 's'}.`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not save the hibernation setting.', true);
  }
});
byId('back-button').addEventListener('click', () => void window.nexus.navigateProvider('back'));
byId('forward-button').addEventListener('click', () => void window.nexus.navigateProvider('forward'));
byId('refresh-button').addEventListener('click', () => {
  void (isLoading ? window.nexus.stopLoading() : window.nexus.refreshProvider());
});
byId<HTMLFormElement>('address-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const input = byId<HTMLInputElement>('address-input');
  void window.nexus.navigateTo(input.value).catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : 'Could not open that address.', true));
  input.blur();
});
byId('zoom-in-button').addEventListener('click', () => void window.nexus.setZoom('in'));
byId('zoom-out-button').addEventListener('click', () => void window.nexus.setZoom('out'));
byId('zoom-reset-button').addEventListener('click', () => void window.nexus.setZoom('reset'));
byId('find-button').addEventListener('click', openFind);
byId('find-close').addEventListener('click', closeFind);
byId('find-next').addEventListener('click', () => runFind(true, true));
byId('find-previous').addEventListener('click', () => runFind(false, true));
byId<HTMLInputElement>('find-input').addEventListener('input', () => runFind(true, false));
byId<HTMLInputElement>('find-input').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') runFind(!event.shiftKey, true);
  if (event.key === 'Escape') closeFind();
});
byId<HTMLSelectElement>('glass-select').addEventListener('change', async (event) => {
  const glass = (event.currentTarget as HTMLSelectElement).value as Glass;
  try {
    await window.nexus.setGlass(glass);
    applyGlass(glass);
  } catch (error) {
    showToast(error instanceof Error ? error.message : 'Could not save the appearance setting.', true);
  }
});
byId('external-button').addEventListener('click', () => {
  void window.nexus.openExternal().catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : 'Could not open the external browser.', true));
});
byId('error-external-button').addEventListener('click', () => {
  void window.nexus.openExternal().catch((error: unknown) =>
    showToast(error instanceof Error ? error.message : 'Could not open the external browser.', true));
});
byId('sidebar-settings').addEventListener('click', () => byId('settings-button').click());
byId('empty-add-provider').addEventListener('click', () => {
  setSettingsOpen(true);
  openProviderForm();
});
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && byId('settings-modal').classList.contains('visible')) {
    setSettingsOpen(false);
    return;
  }
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  const key = event.key.toLowerCase();
  if (key === 'f') {
    event.preventDefault();
    openFind();
  } else if (key === 'l') {
    event.preventDefault();
    const address = byId<HTMLInputElement>('address-input');
    address.focus();
    address.select();
  } else if (key === 'p') {
    event.preventDefault();
    void window.nexus.printPage();
  }
});

function applyAppState(state: AppState): void {
  hibernatedProviderIds = new Set(state.hibernatedProviderIds ?? []);
  loadedProviderIds = new Set(state.loadedProviderIds ?? []);
  byId<HTMLSelectElement>('hibernate-select').value = String(state.hibernateAfterMinutes ?? 10);
}

window.nexus.onAppState((state) => {
  providers = state.providers;
  applyAppState(state);
  if (!providers.some((provider) => provider.id === currentProviderId)) {
    currentProviderId = state.activeProviderId;
  }
  applyTheme(state.theme);
  applyGlass(state.glass ?? 'liquid');
  drawProviders();
  updateViewBounds();
});
window.nexus.onProviderState(showProviderState);
window.nexus.onDownloadState(drawDownloads);
window.nexus.onBrowserToast((message) => showToast(message));
window.nexus.onBrowserCommand((command) => {
  if (command === 'find') openFind();
  if (command === 'close-find') closeFind();
  if (command === 'address') {
    const address = byId<HTMLInputElement>('address-input');
    address.focus();
    address.select();
  }
});
window.nexus.onFindResult((result) => {
  byId('find-count').textContent =
    result.matches > 0 ? `${result.activeMatchOrdinal} of ${result.matches}` : 'No results';
});
window.addEventListener('resize', updateViewBounds);
new ResizeObserver(updateViewBounds).observe(byId('web-content'));

void window.nexus.getAppState().then(async (state) => {
  providers = state.providers;
  applyAppState(state);
  currentProviderId = state.activeProviderId;
  applyTheme(state.theme);
  applyGlass(state.glass ?? 'liquid');
  drawProviders();
  if (currentProviderId) await activateProvider(currentProviderId);
}).catch((error: unknown) => {
  showToast(error instanceof Error ? error.message : 'Nexus AI could not initialize.', true);
});
