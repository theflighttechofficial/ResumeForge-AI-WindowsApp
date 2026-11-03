/**
 * ResumeForge AI — Electron main process.
 *
 * Starts the local core (SQLite storage + local AI service + API on 127.0.0.1 with a
 * per-launch token) which also serves the bundled UI, then opens it in a sandboxed
 * window. The renderer has no Node.js access, cannot navigate away from the app and
 * may only make network requests to the local core.
 */
import { randomBytes } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme, safeStorage, session, shell, systemPreferences, type MenuItemConstructorOptions } from 'electron';
import { PROVIDER_KEY_HOSTS } from '../../shared/src/providers';
import { startCore, type RunningCore } from '../../server/src/core/start';
import { setSecretCipher } from '../../server/src/core/secrets';
import { accountPaths, activeAccountId } from '../../server/src/core/accounts';
import { logger } from '../../server/src/lib/logger';

const here = path.dirname(fileURLToPath(import.meta.url));
const RENDERER_DIR = path.join(here, '..', 'renderer');
const PRELOAD = path.join(here, 'preload.cjs');
const isDev = !app.isPackaged;

/** The only external pages the app may open (in the user's browser, on click). */
const EXTERNAL_ALLOWLIST = new Set(['ollama.com', 'www.ollama.com', 'chatgpt.com', 'www.chatgpt.com', ...PROVIDER_KEY_HOSTS]);

// ---------------------------------------------------------------------------
// Windows 11 look: Mica window material + custom title bar with the native caption buttons
// ---------------------------------------------------------------------------
const TITLE_BAR_HEIGHT = 44;
/** Mica needs Windows 11 22H2 (build 22621) or later. */
const supportsMica = () => process.platform === 'win32' && Number(os.release().split('.')[2] ?? 0) >= 22621;
const overlayColors = (dark: boolean) => ({ color: '#00000000', symbolColor: dark ? '#ffffff' : '#1a1a1a', height: TITLE_BAR_HEIGHT });
/** Windows accent colour as #rrggbb (systemPreferences returns rrggbbaa). */
function accentColor(): string {
  try {
    const c = systemPreferences.getAccentColor?.();
    return c && /^[0-9a-f]{6}/i.test(c) ? `#${c.slice(0, 6)}` : '#0078d4';
  } catch {
    return '#0078d4';
  }
}

if (!app.requestSingleInstanceLock()) app.quit();

let core: RunningCore | null = null;
let win: BrowserWindow | null = null;
const savedPaths = new Set<string>();

// ---------------------------------------------------------------------------
// Data folder: %APPDATA%\ResumeForge AI\  (data\database.sqlite, data\resumes, data\exports, logs)
// ---------------------------------------------------------------------------
const dataDir = () => app.getPath('userData');

// ---------------------------------------------------------------------------
// Microsoft Store (MSIX) build. Windows redirects the package's AppData writes to
// %LOCALAPPDATA%\Packages\<PackageFamilyName>\LocalCache\…; the app itself keeps using the
// normal paths, but Explorer runs outside the package and only sees the real location.
// ---------------------------------------------------------------------------
const isStore = process.windowsStore === true;
/** %LOCALAPPDATA%\Packages\<PackageFamilyName>, derived from the install folder
 *  (…\WindowsApps\<Name>_<Version>_<Arch>_<ResourceId>_<PublisherId>\app\…). */
function packageDataRoot(): string | null {
  const local = process.env.LOCALAPPDATA;
  const parts = process.execPath.split(path.sep);
  const i = parts.findIndex((s) => s.toLowerCase() === 'windowsapps');
  const fields = i >= 0 ? (parts[i + 1] ?? '').split('_') : [];
  return local && fields.length === 5 && fields[0] && fields[4] ? path.join(local, 'Packages', `${fields[0]}_${fields[4]}`) : null;
}
/** The on-disk location of an AppData path as Explorer sees it (unchanged outside MSIX). */
function onDiskPath(p: string): string {
  if (!isStore) return p;
  const root = packageDataRoot();
  if (!root) return p;
  const map: Array<[string, string]> = [[app.getPath('appData'), 'Roaming'], [process.env.LOCALAPPDATA ?? '', 'Local']];
  for (const [base, name] of map) {
    const rel = base ? path.relative(base, p) : '';
    if (!base || rel.startsWith('..') || path.isAbsolute(rel)) continue;
    const real = path.join(root, 'LocalCache', name, rel);
    return existsSync(real) ? real : p;
  }
  return p;
}
/** Default Save folder: the signed-in account's own exports folder. Under MSIX that folder
 *  would be inside the package (hidden from Explorer, deleted on uninstall), so use Documents. */
const exportsDir = () => {
  if (isStore) return path.join(app.getPath('documents'), 'ResumeForge AI', 'Exports');
  const id = activeAccountId();
  return id ? accountPaths(id).exports : path.join(dataDir(), 'data', 'exports');
};

// ---------------------------------------------------------------------------
// Window state
// ---------------------------------------------------------------------------
interface WindowState { width: number; height: number; x?: number; y?: number; maximized?: boolean }
const stateFile = () => path.join(dataDir(), 'window-state.json');
function loadWindowState(): WindowState {
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8')) as WindowState;
    if (s.width >= 800 && s.height >= 600) return s;
  } catch { /* first launch */ }
  return { width: 1360, height: 880 };
}
function saveWindowState(w: BrowserWindow) {
  try {
    const b = w.getNormalBounds();
    writeFileSync(stateFile(), JSON.stringify({ ...b, maximized: w.isMaximized() }));
  } catch { /* not critical */ }
}

// ---------------------------------------------------------------------------
// Network lockdown: the renderer may only reach the local core.
// ---------------------------------------------------------------------------
function lockDownSession(coreUrl: string) {
  const ses = session.defaultSession;
  ses.webRequest.onBeforeRequest((details, callback) => {
    const u = details.url;
    const allowed = u.startsWith(`${coreUrl}/`) || u.startsWith('devtools://') || u.startsWith('data:') || u.startsWith('blob:');
    if (!allowed) logger.warn('blocked renderer request', { url: u.slice(0, 120) });
    callback({ cancel: !allowed });
  });
  ses.setPermissionRequestHandler((_wc, permission, callback) => callback(permission === 'clipboard-sanitized-write'));
  ses.setPermissionCheckHandler((_wc, permission) => permission === 'clipboard-sanitized-write');
}

// ---------------------------------------------------------------------------
// IPC — a small, validated surface (see preload.ts)
// ---------------------------------------------------------------------------
const safeFileName = (name: string) => {
  const base = path.basename(String(name)).replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/^\.+/, '').slice(0, 120);
  return base || 'resume';
};

function registerIpc() {
  ipcMain.handle('rf:save-file', async (event, req: { defaultName: string; data: ArrayBuffer; filters?: Array<{ name: string; extensions: string[] }> }) => {
    if (!win || event.sender !== win.webContents) return { saved: false };
    if (!(req?.data instanceof ArrayBuffer) || req.data.byteLength > 50 * 1024 * 1024) return { saved: false };
    mkdirSync(exportsDir(), { recursive: true });
    const filters = Array.isArray(req.filters)
      ? req.filters.slice(0, 4).map((f) => ({ name: String(f.name).slice(0, 40), extensions: (f.extensions ?? []).map((e) => String(e).replace(/[^a-z0-9]/gi, '').slice(0, 8)).filter(Boolean) }))
      : undefined;
    const r = await dialog.showSaveDialog(win, { defaultPath: path.join(exportsDir(), safeFileName(req.defaultName)), filters });
    if (r.canceled || !r.filePath) return { saved: false };
    await writeFile(r.filePath, Buffer.from(req.data));
    savedPaths.add(r.filePath);
    return { saved: true, path: r.filePath };
  });

  ipcMain.handle('rf:open-external', async (_e, url: string) => {
    try {
      const u = new URL(String(url));
      if (u.protocol !== 'https:' || !EXTERNAL_ALLOWLIST.has(u.hostname)) return false;
      await shell.openExternal(u.toString());
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('rf:open-data-folder', async () => {
    await shell.openPath(onDiskPath(dataDir()));
  });

  ipcMain.handle('rf:show-item', async (_e, p: string) => {
    // only files the user saved through the Save dialog in this session
    if (typeof p === 'string' && savedPaths.has(p)) shell.showItemInFolder(onDiskPath(p));
  });

  // the app's light/dark theme: Mica tint and caption-button colours follow it
  ipcMain.on('rf:set-theme', (event, dark: unknown) => {
    if (!win || event.sender !== win.webContents) return;
    const isDark = dark === true;
    nativeTheme.themeSource = isDark ? 'dark' : 'light';
    try { win.setTitleBarOverlay(overlayColors(isDark)); } catch { /* overlay not available */ }
    if (!supportsMica()) win.setBackgroundColor(isDark ? '#202020' : '#f3f3f3');
  });
}

// ---------------------------------------------------------------------------
// Window
// ---------------------------------------------------------------------------
function createWindow(apiBase: string, token: string) {
  const state = loadWindowState();
  const mica = supportsMica();
  win = new BrowserWindow({
    ...state,
    minWidth: 960,
    minHeight: 640,
    show: false,
    title: 'ResumeForge AI',
    // custom title bar: the page draws it; Windows draws minimize / maximize / close (with Snap layouts)
    titleBarStyle: 'hidden',
    titleBarOverlay: overlayColors(nativeTheme.shouldUseDarkColors),
    ...(mica ? { backgroundMaterial: 'mica' as const, backgroundColor: '#00000000' } : { backgroundColor: nativeTheme.shouldUseDarkColors ? '#202020' : '#f3f3f3' }),
    autoHideMenuBar: true,
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
      devTools: isDev,
      additionalArguments: [`--rf-api=${apiBase}`, `--rf-token=${token}`, `--rf-version=${app.getVersion()}`, `--rf-mica=${mica ? '1' : '0'}`, `--rf-accent=${accentColor()}`, ...(isStore ? ['--rf-store=1', `--rf-data-dir=${onDiskPath(dataDir())}`] : [])],
    },
  });
  if (state.maximized) win.maximize();
  win.once('ready-to-show', () => win?.show());
  win.on('close', () => win && saveWindowState(win));
  win.on('closed', () => { win = null; });

  // never navigate away from the app
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(`${apiBase}/`)) e.preventDefault(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      // job-posting links the user saved open in their browser; nothing opens inside the app
      if (u.protocol === 'https:' || u.protocol === 'http:') void shell.openExternal(u.toString());
    } catch { /* ignore */ }
    return { action: 'deny' };
  });
  win.webContents.on('will-attach-webview', (e) => e.preventDefault());

  // follow the Windows accent colour live (Settings → Personalisation → Colours)
  const onAccent = () => win?.webContents.send('rf:accent', accentColor());
  systemPreferences.on('accent-color-changed', onAccent);
  win.on('closed', () => systemPreferences.removeListener('accent-color-changed', onAccent));

  void win.loadURL(`${apiBase}/`);
}

function buildMenu() {
  // The app draws its own title bar (no menu bar, like other Windows 11 apps). Copy/paste,
  // undo and select-all work natively in text fields; development builds keep a menu for DevTools.
  if (!isDev) {
    Menu.setApplicationMenu(null);
    return;
  }
  const template: MenuItemConstructorOptions[] = [
    { label: 'File', submenu: [{ label: 'Open Data Folder', click: () => void shell.openPath(dataDir()) }, { type: 'separator' }, { role: 'quit' }] },
    { label: 'Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: 'View', submenu: [{ role: 'reload' }, ...(isDev ? [{ role: 'toggleDevTools' } as MenuItemConstructorOptions] : []), { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
    { label: 'Help', submenu: [{ label: `ResumeForge AI ${app.getVersion()}`, enabled: false }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** Online-mode API keys are encrypted with Windows DPAPI via safeStorage. */
function useOsEncryption() {
  if (!safeStorage.isEncryptionAvailable()) return;
  setSecretCipher({
    kind: 'os',
    encrypt: (plain) => `os1:${safeStorage.encryptString(plain).toString('base64')}`,
    decrypt: (stored) => {
      if (!stored.startsWith('os1:')) return null;
      try {
        return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
      } catch {
        return null;
      }
    },
  });
}

/**
 * The desktop app opens straight into the user's data — no sign-in screen. Earlier versions
 * kept data per local account (accounts\<id>\data); the most recently used account is copied
 * (never moved or deleted) into the single data folder once, so nothing is lost.
 * RF_ACCOUNTS=on brings back local accounts.
 */
function useSingleUserData() {
  if (process.env.RF_ACCOUNTS === 'on') { delete process.env.RF_ACCOUNTS; return; }
  process.env.RF_ACCOUNTS = 'off';
  const single = path.join(dataDir(), 'data');
  if (existsSync(path.join(single, 'database.sqlite'))) return;
  try {
    const registry = JSON.parse(readFileSync(path.join(dataDir(), 'accounts.json'), 'utf8')) as { accounts?: Array<{ id: string; lastSignInAt?: string | null; createdAt?: string }> };
    const latest = [...(registry.accounts ?? [])].sort((a, b) => String(b.lastSignInAt ?? b.createdAt ?? '').localeCompare(String(a.lastSignInAt ?? a.createdAt ?? '')))[0];
    const from = latest && /^[A-Za-z0-9_-]+$/.test(latest.id) ? path.join(dataDir(), 'accounts', latest.id, 'data') : null;
    if (from && existsSync(path.join(from, 'database.sqlite'))) {
      cpSync(from, single, { recursive: true, errorOnExist: false, force: false });
      logger.info('copied the last used account into the single-user data folder');
    }
  } catch { /* no earlier accounts */ }
}

async function boot() {
  const token = randomBytes(32).toString('hex');
  useSingleUserData();
  useOsEncryption();
  try {
    core = await startCore({
      port: 0,
      dataDir: dataDir(),
      token,
      shell: 'desktop',
      edition: 'desktop',
      accessCode: null,
      accounts: process.env.RF_ACCOUNTS !== 'off',
      publicHosts: [],
      nodeEnv: 'production',
      appVersion: app.getVersion(),
      allowedOrigins: [],
      staticDir: RENDERER_DIR,
      ollamaUrl: process.env.OLLAMA_HOST && /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(process.env.OLLAMA_HOST) ? process.env.OLLAMA_HOST : 'http://127.0.0.1:11434',
    });
  } catch (err) {
    dialog.showErrorBox('ResumeForge AI could not start', 'The local engine failed to start. Your data has not been changed. Please restart the app.\n\nDetails were written to the log file in the app data folder.');
    logger.error('core failed to start', { err: String((err as Error)?.message ?? err) });
    app.exit(1);
    return;
  }
  lockDownSession(core.url);
  registerIpc();
  buildMenu();
  createWindow(core.url, token);
}

app.on('second-instance', () => {
  if (win) {
    if (win.isMinimized()) win.restore();
    win.focus();
  }
});

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (ev, url) => { if (!core || !url.startsWith(`${core.url}/`)) ev.preventDefault(); });
});

// taskbar grouping, jump lists and notifications use the installer's app id
// (the Store package has its own, assigned by Windows from the package identity)
if (process.platform === 'win32' && !isStore) app.setAppUserModelId('ai.resumeforge.desktop');

app.whenReady().then(boot);

app.on('window-all-closed', () => app.quit());

let quitting = false;
app.on('before-quit', (e) => {
  if (quitting || !core) return;
  // flush the database to disk before exiting
  e.preventDefault();
  quitting = true;
  void core.close().finally(() => app.quit());
});
