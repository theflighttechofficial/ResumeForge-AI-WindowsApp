import os from 'node:os';
import path from 'node:path';
import type { CloudProviderId } from '@resumeforge/shared';

/**
 * Core configuration for the local backend. In the desktop app the Electron main
 * process calls configure() with the AppData location and a per-launch secret;
 * in development the values come from environment variables.
 */
export interface CoreConfig {
  nodeEnv: 'development' | 'production' | 'test';
  /** root folder for everything the app stores (database, resumes, exports, logs) */
  dataDir: string;
  /** shared secret every API request must present (X-RF-Token) */
  token: string;
  /** Ollama endpoint — loopback only, enforced */
  ollamaUrl: string;
  /** browser origins allowed to call the local API */
  allowedOrigins: string[];
  maxUploadMb: number;
  storeOriginalUploads: boolean;
  appVersion: string;
  /** "desktop" inside Electron, "dev" for the browser dev server, "test" in tests, "web" for the hosted edition */
  shell: 'desktop' | 'dev' | 'test' | 'web';
  /** desktop = offline-first app; web = self-hosted website (online AI only, access-code login) */
  edition: 'desktop' | 'web';
  /** online AI endpoints overridden for tests (https, or a loopback stand-in) */
  providerBaseUrls: Partial<Record<CloudProviderId, string>>;
  /** Gemini key from the environment (web deployments); otherwise the user enters it in Settings */
  geminiApiKey: string | null;
  /** web edition: host names the site is served on (Host header allow-list) */
  publicHosts: string[];
  /** web edition: the access code that unlocks the site */
  accessCode: string | null;
  /** desktop edition: local accounts (each person on the PC signs in to their own data) */
  accounts: boolean;
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

/** The app never talks to a remote AI server: only an Ollama on this computer is accepted. */
export function assertLoopbackUrl(url: string): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    throw new Error(`Invalid Ollama URL: ${url}`);
  }
  if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname)) throw new Error(`Ollama must run on this computer (http://127.0.0.1:11434). Refusing remote AI endpoint: ${u.origin}`);
  return u.origin;
}

let cached: CoreConfig | null = null;

function defaults(): CoreConfig {
  const nodeEnv = (process.env.NODE_ENV as CoreConfig['nodeEnv']) || 'development';
  return {
    nodeEnv,
    dataDir: path.resolve(process.env.RF_DATA_DIR || (nodeEnv === 'test' ? path.join(os.tmpdir(), `resumeforge-test-${process.pid}`) : path.join(process.cwd(), '.data'))),
    token: process.env.RF_TOKEN || 'dev-local-token',
    ollamaUrl: assertLoopbackUrl(process.env.OLLAMA_URL || 'http://127.0.0.1:11434'),
    allowedOrigins: (process.env.RF_ALLOWED_ORIGINS || 'http://localhost:5173,http://127.0.0.1:5173').split(',').map((s) => s.trim()).filter(Boolean),
    maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 8),
    storeOriginalUploads: process.env.STORE_ORIGINAL_UPLOADS !== 'false',
    appVersion: process.env.RF_APP_VERSION || '1.0.0',
    shell: nodeEnv === 'test' ? 'test' : process.env.RF_EDITION === 'web' ? 'web' : 'dev',
    edition: process.env.RF_EDITION === 'web' ? 'web' : 'desktop',
    providerBaseUrls: {},
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || null,
    publicHosts: (process.env.RF_PUBLIC_HOSTS || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean),
    accessCode: process.env.RF_ACCESS_CODE?.trim() || null,
    accounts: process.env.RF_EDITION !== 'web' && nodeEnv !== 'test' && process.env.RF_ACCOUNTS !== 'off',
  };
}

export function configure(patch: Partial<CoreConfig>): CoreConfig {
  const next = { ...defaults(), ...cached, ...patch };
  next.ollamaUrl = assertLoopbackUrl(next.ollamaUrl);
  // online providers must be reached over HTTPS (a loopback stand-in is accepted for tests)
  for (const [id, url] of Object.entries(next.providerBaseUrls)) {
    if (!/^https:\/\//.test(url ?? '') && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/.test(url ?? '')) throw new Error(`Invalid base URL for ${id}`);
  }
  if (next.edition === 'web') next.accounts = false;
  cached = next;
  return cached;
}

export function env(): CoreConfig {
  if (!cached) cached = defaults();
  return cached;
}

export function dataPaths(c: CoreConfig = env()) {
  const root = c.dataDir;
  return {
    root,
    db: path.join(root, 'data', 'database.sqlite'),
    resumes: path.join(root, 'data', 'resumes'),
    exports: path.join(root, 'data', 'exports'),
    logs: path.join(root, 'logs'),
  };
}

/** Test helper: reset to defaults. */
export function resetConfigForTests(patch: Partial<CoreConfig> = {}) {
  cached = null;
  return configure({ nodeEnv: 'test', shell: 'test', ...patch });
}
