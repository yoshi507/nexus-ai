import { contextBridge, ipcRenderer } from 'electron';

type Provider = { id: string; name: string; url: string };
type AppState = {
  providers: Provider[];
  theme: 'dark' | 'light' | 'system';
  glass: 'liquid' | 'solid';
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

function on<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: Electron.IpcRendererEvent, payload: T): void => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('nexus', {
  getAppState: (): Promise<AppState> => ipcRenderer.invoke('get-app-state'),
  switchProvider: (providerId: string): Promise<void> => ipcRenderer.invoke('switch-provider', providerId),
  addProvider: (provider: { name: string; url: string }): Promise<Provider> =>
    ipcRenderer.invoke('add-provider', provider),
  updateProvider: (provider: Provider): Promise<Provider> => ipcRenderer.invoke('update-provider', provider),
  removeProvider: (providerId: string): Promise<Provider[]> => ipcRenderer.invoke('remove-provider', providerId),
  openExternal: (): Promise<void> => ipcRenderer.invoke('open-external'),
  refreshProvider: (): Promise<void> => ipcRenderer.invoke('refresh-provider'),
  stopLoading: (): Promise<void> => ipcRenderer.invoke('stop-loading'),
  navigateProvider: (direction: 'back' | 'forward'): Promise<void> =>
    ipcRenderer.invoke('navigate-provider', direction),
  navigateTo: (input: string): Promise<void> => ipcRenderer.invoke('navigate-to', input),
  findInPage: (text: string, forward: boolean, findNext: boolean): Promise<void> =>
    ipcRenderer.invoke('find-in-page', text, forward, findNext),
  stopFind: (): Promise<void> => ipcRenderer.invoke('stop-find'),
  setZoom: (direction: 'in' | 'out' | 'reset'): Promise<number> =>
    ipcRenderer.invoke('set-zoom', direction),
  printPage: (): Promise<void> => ipcRenderer.invoke('print-page'),
  showDownload: (id: number): Promise<void> => ipcRenderer.invoke('show-download', id),
  openDownload: (id: number): Promise<void> => ipcRenderer.invoke('open-download', id),
  setViewBounds: (bounds: { x: number; y: number; width: number; height: number }): Promise<void> =>
    ipcRenderer.invoke('set-view-bounds', bounds),
  setTheme: (theme: AppState['theme']): Promise<void> => ipcRenderer.invoke('set-theme', theme),
  setGlass: (glass: AppState['glass']): Promise<void> => ipcRenderer.invoke('set-glass', glass),
  setHibernateAfter: (minutes: number): Promise<void> =>
    ipcRenderer.invoke('set-hibernate-after', minutes),
  hibernateProvider: (providerId: string): Promise<boolean> =>
    ipcRenderer.invoke('hibernate-provider', providerId),
  setSettingsOpen: (isOpen: boolean): Promise<void> => ipcRenderer.invoke('set-settings-open', isOpen),
  clearProviderSession: (providerId: string): Promise<void> =>
    ipcRenderer.invoke('clear-provider-session', providerId),
  onAppState: (callback: (state: AppState) => void): (() => void) => on('app-state', callback),
  onProviderState: (callback: (state: ProviderState) => void): (() => void) =>
    on('provider-state', callback),
  onDownloadState: (callback: (downloads: DownloadState[]) => void): (() => void) =>
    on('download-state', callback),
  onBrowserCommand: (callback: (command: string) => void): (() => void) =>
    on('browser-command', callback),
  onBrowserToast: (callback: (message: string) => void): (() => void) =>
    on('browser-toast', callback),
  onFindResult: (
    callback: (result: { activeMatchOrdinal: number; matches: number }) => void
  ): (() => void) => on('find-result', callback)
});
