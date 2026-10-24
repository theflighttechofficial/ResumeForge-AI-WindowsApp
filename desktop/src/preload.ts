/**
 * Preload (sandboxed): exposes a tiny, typed bridge to the UI. No Node.js APIs reach
 * the page. The local core address and the per-launch token arrive as process
 * arguments set by the main process.
 */
import { contextBridge, ipcRenderer } from 'electron';

const arg = (name: string) => {
  const prefix = `--${name}=`;
  return process.argv.find((a) => a.startsWith(prefix))?.slice(prefix.length) ?? '';
};

const apiBase = arg('rf-api');
const token = arg('rf-token');

contextBridge.exposeInMainWorld('resumeforge', {
  apiBase,
  token,
  version: arg('rf-version'),
  platform: process.platform,
  desktop: true,
  // Microsoft Store (MSIX) build: data folder as Explorer sees it; uninstalling removes the data
  store: arg('rf-store') === '1',
  dataFolderPath: arg('rf-data-dir') || undefined,
  saveFile: (req: { defaultName: string; data: ArrayBuffer; filters?: Array<{ name: string; extensions: string[] }> }) => ipcRenderer.invoke('rf:save-file', req),
  openExternal: (url: string) => ipcRenderer.invoke('rf:open-external', String(url)),
  openDataFolder: () => ipcRenderer.invoke('rf:open-data-folder'),
  showItemInFolder: (p: string) => ipcRenderer.invoke('rf:show-item', String(p)),
  // Windows 11 window chrome
  mica: arg('rf-mica') === '1',
  titleBarOverlay: process.platform === 'win32' || process.platform === 'linux',
  accentColor: arg('rf-accent'),
  setTheme: (dark: boolean) => ipcRenderer.send('rf:set-theme', dark === true),
  onAccentColor: (cb: (hex: string) => void) => {
    const listener = (_e: unknown, hex: unknown) => { if (typeof hex === 'string' && /^#[0-9a-f]{6}$/i.test(hex)) cb(hex); };
    ipcRenderer.on('rf:accent', listener);
    return () => { ipcRenderer.removeListener('rf:accent', listener); };
  },
});
