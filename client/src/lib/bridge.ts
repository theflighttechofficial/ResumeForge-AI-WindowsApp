/**
 * Connection to the desktop shell.
 *
 * In the Windows app, the Electron preload script exposes `window.resumeforge`
 * with the address of the local core (127.0.0.1 only) and the per-launch token.
 * During development in a browser (and in automated tests) the same object is
 * provided by a small script, or we fall back to the Vite proxy + dev token.
 */

export interface SaveFileRequest {
  defaultName: string;
  data: ArrayBuffer;
  /** e.g. [{ name: 'PDF', extensions: ['pdf'] }] */
  filters?: Array<{ name: string; extensions: string[] }>;
}

export interface SaveFileResult {
  saved: boolean;
  path?: string;
}

export interface ResumeForgeBridge {
  apiBase: string;
  token: string;
  platform: string;
  version: string;
  /** true inside the Electron app */
  desktop: boolean;
  saveFile?(req: SaveFileRequest): Promise<SaveFileResult>;
  /** opens an allow-listed https link (e.g. the official Ollama download page) in the default browser */
  openExternal?(url: string): Promise<boolean>;
  openDataFolder?(): Promise<void>;
  /** Microsoft Store (MSIX) build: uninstalling the app removes its data */
  store?: boolean;
  /** Microsoft Store build: the data folder's real location on disk (what Explorer shows) */
  dataFolderPath?: string;
  showItemInFolder?(path: string): Promise<void>;
  /** Windows 11: the window uses the Mica material (the page background stays transparent) */
  mica?: boolean;
  /** the native caption buttons are drawn over the page (custom title bar) */
  titleBarOverlay?: boolean;
  /** Windows accent colour, e.g. "#0078d4" */
  accentColor?: string;
  /** keeps the caption buttons readable in light and dark theme */
  setTheme?(dark: boolean): void;
  /** called when the user changes the Windows accent colour */
  onAccentColor?(cb: (hex: string) => void): () => void;
}

declare global {
  interface Window {
    resumeforge?: ResumeForgeBridge;
  }
}

const SESSION_KEY = 'rf.webSession';

/** Web edition: the signed session token from the sign-in screen (kept in this browser). */
export function webSessionToken(): string | null {
  try { return localStorage.getItem(SESSION_KEY); } catch { return null; }
}
export function setWebSessionToken(token: string | null) {
  try {
    if (token) localStorage.setItem(SESSION_KEY, token);
    else localStorage.removeItem(SESSION_KEY);
  } catch { /* storage unavailable: the user signs in again next time */ }
}

const fallback = (): ResumeForgeBridge => ({
  apiBase: '',
  token: webSessionToken() ?? (import.meta.env.VITE_RF_TOKEN as string | undefined) ?? 'dev-local-token',
  platform: 'web',
  version: 'dev',
  desktop: false,
});

export function bridge(): ResumeForgeBridge {
  return (typeof window !== 'undefined' && window.resumeforge) || fallback();
}

/** Links the app may open in the user's browser. Everything else is refused. */
export const EXTERNAL_LINKS = {
  ollamaDownload: 'https://ollama.com/download',
  ollamaWindows: 'https://ollama.com/download/windows',
  chatgpt: 'https://chatgpt.com/',
} as const;

export async function openExternal(url: string): Promise<void> {
  const b = bridge();
  if (b.openExternal) {
    await b.openExternal(url);
    return;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
}

/** Saves bytes with the native "Save as" dialog in the desktop app; downloads in a browser. */
export async function saveBytes(req: SaveFileRequest): Promise<SaveFileResult> {
  const b = bridge();
  if (b.saveFile) return b.saveFile(req);
  const url = URL.createObjectURL(new Blob([req.data]));
  const a = document.createElement('a');
  a.href = url;
  a.download = req.defaultName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { saved: true };
}
