import { bridge, saveBytes, type SaveFileResult } from './bridge';

/**
 * Client for the local ResumeForge core. It only ever talks to 127.0.0.1 on this
 * computer, and every request carries the per-launch app token.
 */

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}

let onUnauthorized: (err: ApiError) => void = () => undefined;
/** Called when the server says the session is missing or expired (web edition). */
export function setUnauthorizedHandler(fn: (err: ApiError) => void) {
  onUnauthorized = fn;
}

const base = () => `${bridge().apiBase.replace(/\/$/, '')}/api`;

/** Local accounts: the signed-in account's session (memory only — closing the app signs out). */
let accountSession: string | null = null;
export function setAccountSession(session: string | null) {
  accountSession = session;
}
export function hasAccountSession() {
  return accountSession !== null;
}

function headers(extra?: Record<string, string>) {
  return { 'X-RF-Token': bridge().token, ...(accountSession ? { 'X-RF-Account': accountSession } : {}), ...extra };
}

async function toError(res: Response): Promise<ApiError> {
  let body: { error?: { code?: string; message?: string; details?: unknown } } = {};
  try { body = await res.json(); } catch { /* non-JSON */ }
  const message = body.error?.message ?? (res.status >= 500 ? 'ResumeForge had a problem completing that. Please try again.' : `Request failed (${res.status}).`);
  return new ApiError(res.status, body.error?.code ?? 'error', message, body.error?.details);
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal; form?: FormData } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      method: init.method ?? (init.body !== undefined || init.form ? 'POST' : 'GET'),
      headers: headers(init.form ? undefined : init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined),
      body: init.form ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      signal: init.signal,
    });
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    throw new ApiError(0, 'core_unreachable', 'The ResumeForge engine is not responding. Restart the app if this continues.');
  }
  if (!res.ok) {
    const err = await toError(res);
    if (res.status === 401 && !path.startsWith('/session') && !/^\/accounts\/[^/]+\/(sign-in|recover)$/.test(path) && !path.startsWith('/accounts/current')) onUnauthorized(err);
    throw err;
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

const FILTERS: Record<string, { name: string; extensions: string[] }> = {
  pdf: { name: 'PDF document', extensions: ['pdf'] },
  docx: { name: 'Word document', extensions: ['docx'] },
  json: { name: 'JSON data', extensions: ['json'] },
};

export interface FetchedFile {
  name: string;
  data: ArrayBuffer;
  headers: Headers;
}

/** Fetches a generated file (export) from the core without saving it yet. */
export async function apiFetchFile(path: string, fallbackName: string): Promise<FetchedFile> {
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, { headers: headers() });
  } catch {
    throw new ApiError(0, 'core_unreachable', 'The ResumeForge engine is not responding. Restart the app if this continues.');
  }
  if (!res.ok) throw await toError(res);
  const disp = res.headers.get('Content-Disposition') ?? '';
  const name = /filename="([^"]+)"/.exec(disp)?.[1] ?? fallbackName;
  return { name, data: await res.arrayBuffer(), headers: res.headers };
}

/** Saves a fetched file: native "Save as" dialog in the desktop app (defaulting to the exports folder), a download in a browser. */
export function saveFetchedFile(f: FetchedFile): Promise<SaveFileResult> {
  const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
  return saveBytes({ defaultName: f.name, data: f.data, filters: FILTERS[ext] ? [FILTERS[ext]] : undefined });
}

/** Fetch + save in one step. */
export async function apiDownload(path: string, fallbackName: string): Promise<{ headers: Headers; saved: SaveFileResult }> {
  const f = await apiFetchFile(path, fallbackName);
  return { headers: f.headers, saved: await saveFetchedFile(f) };
}

/** Writes a UI error to the app's local log file (best effort, never throws). */
export function reportClientError(where: string, err: unknown) {
  const e = err instanceof Error ? err : new Error(String(err));
  void fetch(`${base()}/client-error`, { method: 'POST', headers: headers({ 'Content-Type': 'application/json' }), body: JSON.stringify({ where, message: `${e.name}: ${e.message}`, stack: e.stack ?? '' }) }).catch(() => undefined);
}

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message && !/^(TypeError|ReferenceError)/.test(err.name)) return err.message;
  return 'Something went wrong. Please try again.';
}
