import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AccountSummary, AppConfig, LocalAIStatus, ProfilePreferences } from '@resumeforge/shared';
import { api, ApiError, setAccountSession, setUnauthorizedHandler } from './api';
import { setWebSessionToken } from './bridge';

export interface Profile {
  id: string;
  fullName: string;
  preferences: ProfilePreferences;
  createdAt: string;
}

interface AppState {
  /**
   * locked      web edition: access code required
   * signed_out  desktop: choose an account and sign in
   */
  status: 'loading' | 'ready' | 'unreachable' | 'locked' | 'signed_out';
  config: AppConfig | null;
  /** live AI status (polled) */
  ai: LocalAIStatus | null;
  profile: Profile | null;
  /** the signed-in local account (desktop) */
  account: AccountSummary | null;
  online: boolean;
  retry(): void;
  /** re-checks Ollama/models/hardware now */
  refreshAI(force?: boolean): Promise<LocalAIStatus | null>;
  setAI(ai: LocalAIStatus): void;
  updateProfile(patch: { fullName?: string; preferences?: Partial<ProfilePreferences> }): Promise<Profile>;
  setAccount(a: AccountSummary): void;
  /** desktop: start using the app with an account session from sign-in / create / recover */
  beginSession(session: string): void;
  /** desktop: sign out of the account (keeps the app open on the sign-in screen) */
  lock(opts?: { chooseAccount?: boolean }): Promise<void>;
  /** the lock screen pre-selects this account (null = show the account list) */
  lastAccountId: string | null;
  /** the lock screen opens on the account list (Switch account) */
  chooseAccount: boolean;
  /** web edition */
  signIn(accessCode: string): Promise<void>;
  signOut(): void;
}

const Ctx = createContext<AppState | null>(null);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The desktop shell starts the core just before the window, so retry briefly. */
async function fetchConfig(): Promise<AppConfig> {
  const delays = [300, 600, 1000, 1500, 2500, 4000];
  let lastErr: unknown;
  for (let i = 0; i <= delays.length; i++) {
    try {
      return await api<AppConfig>('/config');
    } catch (err) {
      lastErr = err;
      const retryable = !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
      if (!retryable || i === delays.length) break;
      await sleep(delays[i]);
    }
  }
  throw lastErr;
}

export function AppProvider({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const [status, setStatus] = useState<AppState['status']>('loading');
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [ai, setAIState] = useState<LocalAIStatus | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [account, setAccount] = useState<AccountSummary | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));
  const [attempt, setAttempt] = useState(0);
  const [lastAccountId, setLastAccountId] = useState<string | null>(null);
  const [chooseAccount, setChooseAccount] = useState(false);
  const pulling = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setStatus((s) => (s === 'signed_out' ? s : 'loading'));
    (async () => {
      try {
        const cfg = await fetchConfig();
        if (cancelled) return;
        setConfig(cfg);
        setAIState(cfg.ai);
        if (cfg.accounts.enabled && !cfg.accounts.current) {
          setAccount(null);
          setProfile(null);
          setStatus('signed_out');
          return;
        }
        const me = await api<{ profile: Profile }>('/me').then((r) => r.profile);
        if (cancelled) return;
        setAccount(cfg.accounts.current);
        setProfile(me);
        setStatus('ready');
      } catch (err) {
        if (cancelled) return;
        if (err instanceof ApiError && err.code === 'signed_out') setStatus('signed_out');
        else setStatus(err instanceof ApiError && err.status === 401 ? 'locked' : 'unreachable');
      }
    })();
    return () => { cancelled = true; };
  }, [attempt]);

  useEffect(() => {
    const up = () => setOnline(true);
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, []);

  const refreshAI = useCallback(async (force = false) => {
    try {
      const r = await api<{ ai: LocalAIStatus }>(`/ai/status${force ? '?refresh=1' : ''}`);
      setAIState(r.ai);
      return r.ai;
    } catch {
      return null;
    }
  }, []);

  // Poll the AI status: every 3 s while a model downloads, otherwise every 20 s.
  pulling.current = ai?.pull?.status === 'downloading' || ai?.pull?.status === 'verifying';
  useEffect(() => {
    if (status !== 'ready') return;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (document.visibilityState === 'visible') await refreshAI();
      t = setTimeout(tick, pulling.current ? 3000 : 20_000);
    };
    t = setTimeout(tick, pulling.current ? 3000 : 20_000);
    return () => clearTimeout(t);
  }, [status, refreshAI, ai?.pull?.status]);

  const updateProfile = useCallback(async (patch: { fullName?: string; preferences?: Partial<ProfilePreferences> }) => {
    const r = await api<{ profile: Profile }>('/me', { method: 'PUT', body: patch });
    setProfile(r.profile);
    return r.profile;
  }, []);

  /** Nothing from the previous account may stay in memory. */
  const forgetSession = useCallback(() => {
    setAccountSession(null);
    qc.cancelQueries();
    qc.clear();
    setProfile(null);
    setAccount(null);
  }, [qc]);

  useEffect(() => {
    setUnauthorizedHandler((err) => {
      if (err.code === 'signed_out') {
        forgetSession();
        setStatus('signed_out');
      } else setStatus((s) => (s === 'ready' ? 'locked' : s));
    });
  }, [forgetSession]);

  const beginSession = useCallback((session: string) => {
    qc.clear();
    setAccountSession(session);
    setAttempt((a) => a + 1);
  }, [qc]);

  const lock = useCallback(async (opts: { chooseAccount?: boolean } = {}) => {
    setLastAccountId(account?.id ?? null);
    setChooseAccount(Boolean(opts.chooseAccount));
    try { await api('/accounts/sign-out', { body: {} }); } catch { /* signing out locally is enough */ }
    forgetSession();
    setStatus('signed_out');
  }, [forgetSession, account?.id]);

  // Auto-lock after the chosen number of idle minutes.
  const autoLock = profile?.preferences.autoLockMinutes ?? 0;
  useEffect(() => {
    if (status !== 'ready' || !config?.accounts.enabled || !autoLock) return;
    let last = Date.now();
    const bump = () => { last = Date.now(); };
    const events = ['pointerdown', 'keydown', 'wheel', 'pointermove'] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    const t = setInterval(() => { if (Date.now() - last > autoLock * 60_000) void lock(); }, 15_000);
    return () => { clearInterval(t); events.forEach((e) => window.removeEventListener(e, bump)); };
  }, [status, config?.accounts.enabled, autoLock, lock]);

  const signIn = useCallback(async (accessCode: string) => {
    const r = await api<{ token: string }>('/session', { body: { accessCode } });
    setWebSessionToken(r.token);
    setAttempt((a) => a + 1);
  }, []);
  const signOut = useCallback(() => {
    setWebSessionToken(null);
    qc.clear();
    setStatus('locked');
  }, [qc]);

  const value = useMemo<AppState>(
    () => ({ status, config, ai, profile, account, online, retry: () => setAttempt((a) => a + 1), refreshAI, setAI: setAIState, updateProfile, setAccount, beginSession, lock, lastAccountId, chooseAccount, signIn, signOut }),
    [status, config, ai, profile, account, online, refreshAI, updateProfile, beginSession, lock, lastAccountId, chooseAccount, signIn, signOut],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside <AppProvider>');
  return v;
}

/** True when AI features can run right now (local model running, or Online mode with a key). */
export function aiAvailable(ai: LocalAIStatus | null): boolean {
  return ai?.state === 'ready' || ai?.state === 'lightweight' || ai?.state === 'online' || ai?.state === 'online_error';
}
