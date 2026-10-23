import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowRight, Check, Copy, Download, Eye, EyeOff, HardDrive, KeyRound, Loader2, Lock, Moon, Plus, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import { toast } from 'sonner';
import type { AccountSummary, AccountsOverview, SignInResult } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app';
import { bridge, saveBytes } from '@/lib/bridge';
import { useTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';
import { TitleBar } from '@/components/layout/TitleBar';
import { Avatar } from '@/components/account/Avatar';
import { BRAND, LogoMark } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';

type View =
  | { kind: 'loading' }
  | { kind: 'choose' }
  | { kind: 'signin'; account: AccountSummary }
  | { kind: 'create'; first: boolean }
  | { kind: 'recover'; account: AccountSummary }
  | { kind: 'code'; result: SignInResult; reason: 'created' | 'recovered' };

const EASE = [0.1, 0.9, 0.2, 1] as const;

/** Animated Windows-11-style wallpaper (soft accent blooms) behind the lock screen. */
export function Bloom() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0" style={{ background: 'linear-gradient(160deg, color-mix(in oklab, var(--sys-accent) 38%, #0a1230) 0%, #0a1026 45%, color-mix(in oklab, var(--sys-accent) 30%, #120a2a) 100%)' }} />
      <div className="rf-bloom absolute left-[2%] top-[10%] size-[52vmax] rounded-full opacity-80 blur-[80px]" style={{ background: 'radial-gradient(circle at 35% 35%, color-mix(in oklab, var(--sys-accent) 80%, #93c5fd) 0%, transparent 62%)' }} />
      <div className="rf-bloom-2 absolute right-[-12%] top-[-18%] size-[46vmax] rounded-full opacity-75 blur-[90px]" style={{ background: 'radial-gradient(circle at 55% 45%, color-mix(in oklab, var(--sys-accent) 45%, #c084fc) 0%, transparent 62%)' }} />
      <div className="rf-bloom-3 absolute bottom-[-24%] left-[28%] size-[44vmax] rounded-full opacity-70 blur-[100px]" style={{ background: 'radial-gradient(circle, color-mix(in oklab, var(--sys-accent) 60%, #67e8f9) 0%, transparent 62%)' }} />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_55%,rgba(0,0,0,0.28))]" />
    </div>
  );
}

function Clock() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15_000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="select-none text-white drop-shadow-[0_2px_12px_rgba(0,0,0,0.35)]">
      <div className="font-display text-[64px] font-semibold leading-none tracking-tight tabular-nums">{now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</div>
      <div className="mt-2 text-lg font-medium text-white/85">{now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })}</div>
    </div>
  );
}

/** Windows sign-in style password box: reveal button and an arrow to submit, inside the field. */
function PasswordBox({ value, onChange, onSubmit, busy, placeholder = 'Password', autoFocus, label, invalid, autoComplete = 'current-password' }: {
  value: string; onChange(v: string): void; onSubmit?: () => void; busy?: boolean; placeholder?: string; autoFocus?: boolean; label: string; invalid?: boolean; autoComplete?: string;
}) {
  const [show, setShow] = useState(false);
  return (
    <div className={cn('flex h-10 w-full items-center overflow-hidden rounded-md border border-white/25 bg-white/12 text-white backdrop-blur-xl transition-[background-color,box-shadow] focus-within:bg-white/20 focus-within:shadow-[inset_0_-2px_0_var(--sys-accent)]', invalid && 'shadow-[inset_0_-2px_0_#ff99a4]')}>
      <input
        type={show ? 'text' : 'password'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onSubmit) { e.preventDefault(); onSubmit(); } }}
        placeholder={placeholder}
        aria-label={label}
        aria-invalid={invalid || undefined}
        autoFocus={autoFocus}
        autoComplete={autoComplete}
        spellCheck={false}
        className="h-full min-w-0 flex-1 bg-transparent px-3 text-[15px] outline-none placeholder:text-white/60"
      />
      {value && (
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? 'Hide password' : 'Show password'} className="flex h-full w-9 items-center justify-center text-white/75 hover:bg-white/10">
          {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        </button>
      )}
      {onSubmit && (
        <button type="button" onClick={onSubmit} disabled={!value || busy} aria-label="Sign in" className="flex h-full w-10 items-center justify-center bg-white/10 text-white transition-colors hover:bg-[var(--sys-accent)] disabled:opacity-50 disabled:hover:bg-white/10">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <ArrowRight className="size-4" />}
        </button>
      )}
    </div>
  );
}

function strength(pw: string): { score: 0 | 1 | 2 | 3 | 4; label: string } {
  if (!pw) return { score: 0, label: '' };
  let s = 0;
  if (pw.length >= 8) s++;
  if (pw.length >= 12) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^A-Za-z0-9]/.test(pw)) s++;
  if (pw.length < 8) s = 0;
  const score = Math.min(4, Math.max(pw.length >= 8 ? 1 : 0, s)) as 0 | 1 | 2 | 3 | 4;
  return { score, label: ['Too short', 'Fair', 'Good', 'Strong', 'Very strong'][score] };
}

function GlassPanel({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn('w-full max-w-[380px] rounded-2xl border border-white/15 bg-white/8 p-6 text-white shadow-[0_24px_64px_rgba(0,0,0,0.35)] backdrop-blur-2xl', className)}>{children}</div>;
}

const glassInput = 'h-10 w-full rounded-md border border-white/25 bg-white/12 px-3 text-[15px] text-white outline-none backdrop-blur-xl transition-[background-color,box-shadow] placeholder:text-white/60 focus:bg-white/20 focus:shadow-[inset_0_-2px_0_var(--sys-accent)]';

/**
 * Local accounts: the first screen of the desktop app. Looks and works like the
 * Windows 11 sign-in screen — pick your account, enter your password. Each account
 * has its own resumes, jobs, settings and API keys; nothing is online.
 */
export default function LockScreen() {
  const { beginSession, lastAccountId, chooseAccount } = useApp();
  const { resolved, setTheme } = useTheme();
  const [overview, setOverview] = useState<AccountsOverview | null>(null);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    api<AccountsOverview>('/accounts')
      .then((o) => {
        if (cancelled) return;
        setOverview(o);
        // Lock: back to the same account. Switch account: the list. App start: the most recent account.
        const pre = o.accounts.find((a) => a.id === lastAccountId);
        if (!o.accounts.length) setView({ kind: 'create', first: true });
        else if (chooseAccount) setView({ kind: 'choose' });
        else setView({ kind: 'signin', account: pre ?? o.accounts[0] });
      })
      .catch((e) => !cancelled && setLoadError(errorMessage(e)));
    return () => { cancelled = true; };
  }, [lastAccountId, chooseAccount]);

  // the sign-in screen is always dark: keep the window's caption buttons light on it
  useEffect(() => {
    bridge().setTheme?.(true);
    return () => bridge().setTheme?.(resolved === 'dark');
  }, [resolved]);

  const accounts = overview?.accounts ?? [];
  const finish = (r: SignInResult) => {
    // a different person starts on Home; unlocking your own account returns to where you were
    if (r.account.id !== lastAccountId) window.location.hash = '#/';
    beginSession(r.session);
  };

  return (
    <div className="dark relative flex h-dvh flex-col overflow-hidden bg-[#05070d] text-white">
      <Bloom />
      <TitleBar title={BRAND.name + ' AI'} className="relative text-white [&_span]:text-white/85" />

      <div className="relative flex min-h-0 flex-1">
        {/* time and date */}
        <div className="absolute left-10 top-6 max-md:hidden">
          <Clock />
        </div>

        <div className="flex flex-1 items-center justify-center px-6 pb-20">
          {loadError && <GlassPanel><p role="alert">{loadError}</p></GlassPanel>}
          <AnimatePresence mode="wait">
            {view.kind === 'loading' && !loadError && (
              <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}><Loader2 className="size-6 animate-spin text-white/70" aria-label="Loading" /></motion.div>
            )}
            {view.kind === 'choose' && (
              <motion.div key="choose" className="grid justify-items-center gap-8" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.4, ease: EASE }}>
                <div className="text-center">
                  <h1 className="font-display text-3xl font-semibold">Who’s using ResumeForge?</h1>
                  <p className="mt-2 text-white/70">Each account has its own resumes, jobs and settings on this PC.</p>
                </div>
                <div className="flex max-w-3xl flex-wrap justify-center gap-4" aria-label="Accounts">
                  {accounts.map((a, i) => (
                    <motion.button key={a.id} type="button" onClick={() => setView({ kind: 'signin', account: a })}
                      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * i, duration: 0.4, ease: EASE }}
                      className="group grid w-36 justify-items-center gap-3 rounded-2xl border border-transparent p-4 transition-colors hover:border-white/15 hover:bg-white/10 focus-visible:border-white/30">
                      <Avatar account={a} size="lg" className="transition-transform duration-300 group-hover:scale-105" />
                      <span className="max-w-full truncate text-sm font-medium">{a.name}</span>
                    </motion.button>
                  ))}
                  <motion.button type="button" onClick={() => setView({ kind: 'create', first: false })}
                    initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.04 * accounts.length, duration: 0.4, ease: EASE }}
                    className="group grid w-36 justify-items-center gap-3 rounded-2xl border border-transparent p-4 transition-colors hover:border-white/15 hover:bg-white/10">
                    <span className="flex size-16 items-center justify-center rounded-full border-2 border-dashed border-white/40 transition-transform duration-300 group-hover:scale-105"><Plus className="size-6" /></span>
                    <span className="text-sm font-medium text-white/85">Add account</span>
                  </motion.button>
                </div>
              </motion.div>
            )}
            {view.kind === 'signin' && <SignInPanel key={`signin-${view.account.id}`} account={view.account} onDone={finish} onForgot={() => setView({ kind: 'recover', account: view.account })} />}
            {view.kind === 'create' && (
              <CreatePanel key="create" first={view.first} legacy={Boolean(overview?.legacyData && view.first)} existing={accounts.length}
                onCancel={accounts.length ? () => setView({ kind: 'choose' }) : undefined}
                onDone={(r) => setView({ kind: 'code', result: r, reason: 'created' })} />
            )}
            {view.kind === 'recover' && <RecoverPanel key="recover" account={view.account} onCancel={() => setView({ kind: 'signin', account: view.account })} onDone={(r) => setView({ kind: 'code', result: r, reason: 'recovered' })} />}
            {view.kind === 'code' && <RecoveryCodePanel key="code" result={view.result} reason={view.reason} onContinue={() => finish(view.result)} />}
          </AnimatePresence>
        </div>

        {/* other accounts, like the Windows sign-in screen */}
        {view.kind === 'signin' && accounts.length > 0 && (
          <div className="absolute bottom-6 left-6 grid gap-1" aria-label="Other accounts">
            {accounts.filter((a) => a.id !== view.account.id).map((a) => (
              <button key={a.id} type="button" onClick={() => setView({ kind: 'signin', account: a })} className="flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors hover:bg-white/10">
                <Avatar account={a} size="sm" /> {a.name}
              </button>
            ))}
            <button type="button" onClick={() => setView({ kind: 'create', first: false })} className="flex items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-white/85 transition-colors hover:bg-white/10">
              <span className="flex size-8 items-center justify-center rounded-full bg-white/12"><UserPlus className="size-4" /></span> Add account
            </button>
          </div>
        )}

        <div className="absolute bottom-6 right-6 flex items-center gap-2 text-xs text-white/75">
          <span className="flex items-center gap-1.5 rounded-full bg-white/8 px-3 py-1.5 backdrop-blur"><HardDrive className="size-3.5" /> Accounts and data stay on this PC</span>
          <button type="button" onClick={() => setTheme(resolved === 'dark' ? 'light' : 'dark')} aria-label="Switch app theme" className="flex size-8 items-center justify-center rounded-full bg-white/8 backdrop-blur transition-colors hover:bg-white/15">
            {resolved === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </button>
        </div>
      </div>
    </div>
  );
}

function SignInPanel({ account, onDone, onForgot }: { account: AccountSummary; onDone(r: SignInResult): void; onForgot(): void }) {
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shake, setShake] = useState(0);
  const submit = async () => {
    if (!pw || busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await api<SignInResult>(`/accounts/${account.id}/sign-in`, { body: { password: pw } }));
    } catch (e) {
      setError(errorMessage(e));
      setPw('');
      setShake((s) => s + 1);
      setBusy(false);
    }
  };
  return (
    <motion.div className="grid w-full max-w-[340px] justify-items-center gap-5" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45, ease: EASE }}>
      <Avatar account={account} size="xl" ring />
      <h1 className="font-display text-[28px] font-semibold leading-tight">{account.name}</h1>
      <motion.div className="grid w-full gap-3" animate={shake ? { x: [0, -10, 9, -6, 4, 0] } : undefined} transition={{ duration: 0.4 }} key={shake}>
        <PasswordBox value={pw} onChange={(v) => { setPw(v); setError(null); }} onSubmit={submit} busy={busy} autoFocus label={`Password for ${account.name}`} invalid={Boolean(error)} />
      </motion.div>
      <AnimatePresence>
        {error && (
          <motion.p role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="text-center text-sm text-white/90">{error}</motion.p>
        )}
      </AnimatePresence>
      <button type="button" onClick={onForgot} className="text-sm text-white/80 underline-offset-4 hover:text-white hover:underline">I forgot my password</button>
    </motion.div>
  );
}

function CreatePanel({ first, legacy, existing, onCancel, onDone }: { first: boolean; legacy: boolean; existing: number; onCancel?: () => void; onDone(r: SignInResult): void }) {
  const [name, setName] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const st = strength(pw);
  const mismatch = pw2.length > 0 && pw !== pw2;
  const ok = name.trim().length > 0 && pw.length >= 8 && pw === pw2;
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      onDone(await api<SignInResult>('/accounts', { body: { name: name.trim(), password: pw } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <motion.div className="grid w-full justify-items-center gap-6" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45, ease: EASE }}>
      {first && (
        <div className="grid justify-items-center gap-3 text-center">
          <LogoMark className="size-14 drop-shadow-[0_8px_24px_rgba(0,0,0,0.35)]" />
          <h1 className="font-display text-3xl font-semibold">Welcome to ResumeForge AI</h1>
          <p className="max-w-md text-white/75">Create your local account. It protects your resumes with a password and keeps them separate from anyone else who uses this PC. Nothing is sent online.</p>
        </div>
      )}
      <GlassPanel>
        <form onSubmit={submit} className="grid gap-4" aria-label="Create account">
          {!first && <h1 className="font-display text-xl font-semibold">Add an account</h1>}
          <label className="grid gap-1.5 text-sm">
            <span className="text-white/85">Your name</span>
            <input className={glassInput} value={name} onChange={(e) => setName(e.target.value)} maxLength={40} autoFocus autoComplete="name" aria-label="Your name" placeholder="e.g. Priya" />
          </label>
          <div className="grid gap-1.5 text-sm">
            <span className="text-white/85">Password</span>
            <PasswordBox value={pw} onChange={setPw} label="Password" placeholder="At least 8 characters" autoComplete="new-password" />
            <div className="flex items-center gap-2" aria-live="polite">
              <div className="flex flex-1 gap-1">
                {[1, 2, 3, 4].map((i) => <span key={i} className={cn('h-1 flex-1 rounded-full bg-white/20 transition-colors duration-300', st.score >= i && (st.score <= 1 ? 'bg-amber-400' : st.score === 2 ? 'bg-lime-400' : 'bg-emerald-400'))} />)}
              </div>
              <span className="w-20 text-right text-xs text-white/70">{st.label}</span>
            </div>
          </div>
          <div className="grid gap-1.5 text-sm">
            <span className="text-white/85">Confirm password</span>
            <PasswordBox value={pw2} onChange={setPw2} label="Confirm password" placeholder="Type it again" invalid={mismatch} autoComplete="new-password" />
            {mismatch && <span className="text-xs text-[#ffb3bb]">The passwords don’t match.</span>}
          </div>
          {legacy && (
            <p className="flex gap-2 rounded-lg bg-white/10 p-3 text-xs text-white/85"><ShieldCheck className="size-4 shrink-0" /> Your existing resumes, jobs and settings on this PC will move into this account.</p>
          )}
          {error && <p role="alert" className="text-sm text-[#ffb3bb]">{error}</p>}
          <div className="flex items-center gap-2 pt-1">
            <Button type="submit" loading={busy} disabled={!ok} className="flex-1 bg-[var(--sys-accent)] text-white hover:bg-[var(--sys-accent)]/90"><UserPlus /> Create account</Button>
            {onCancel && <Button type="button" variant="ghost" className="text-white hover:bg-white/10" onClick={onCancel}>Cancel</Button>}
          </div>
          <p className="text-center text-[11px] text-white/60">{existing ? `${existing} account${existing === 1 ? '' : 's'} on this PC` : 'Your password never leaves this PC — it is stored only as a secure hash.'}</p>
        </form>
      </GlassPanel>
    </motion.div>
  );
}

function RecoverPanel({ account, onCancel, onDone }: { account: AccountSummary; onCancel(): void; onDone(r: SignInResult): void }) {
  const [code, setCode] = useState('');
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onDone(await api<SignInResult>(`/accounts/${account.id}/recover`, { body: { recoveryCode: code, newPassword: pw } }));
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45, ease: EASE }} className="w-full max-w-[380px]">
      <GlassPanel>
        <form onSubmit={submit} className="grid gap-4" aria-label="Reset password">
          <div className="flex items-center gap-3">
            <Avatar account={account} size="md" />
            <div>
              <h1 className="font-display text-lg font-semibold">Reset your password</h1>
              <p className="text-xs text-white/70">{account.name}</p>
            </div>
          </div>
          <p className="text-sm text-white/80">Enter the recovery code you saved when you created this account.</p>
          <label className="grid gap-1.5 text-sm">
            <span className="text-white/85">Recovery code</span>
            <input className={cn(glassInput, 'font-mono uppercase tracking-wider')} value={code} onChange={(e) => setCode(e.target.value)} placeholder="XXXX-XXXX-XXXX-XXXX-XXXX-XXXX" autoFocus aria-label="Recovery code" spellCheck={false} />
          </label>
          <div className="grid gap-1.5 text-sm">
            <span className="text-white/85">New password</span>
            <PasswordBox value={pw} onChange={setPw} label="New password" placeholder="At least 8 characters" autoComplete="new-password" />
          </div>
          {error && <p role="alert" className="text-sm text-[#ffb3bb]">{error}</p>}
          <div className="flex gap-2">
            <Button type="submit" loading={busy} disabled={code.trim().length < 10 || pw.length < 8} className="flex-1 bg-[var(--sys-accent)] text-white hover:bg-[var(--sys-accent)]/90"><KeyRound /> Reset password</Button>
            <Button type="button" variant="ghost" className="text-white hover:bg-white/10" onClick={onCancel}>Back</Button>
          </div>
        </form>
      </GlassPanel>
    </motion.div>
  );
}

function RecoveryCodePanel({ result, reason, onContinue }: { result: SignInResult; reason: 'created' | 'recovered'; onContinue(): void }) {
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const code = result.recoveryCode ?? '';
  const ref = useRef<HTMLButtonElement>(null);
  const groups = useMemo(() => code.split('-'), [code]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setSaved(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error('Could not copy — write the code down instead.');
    }
  };
  const download = async () => {
    const text = `ResumeForge AI — recovery code\n\nAccount: ${result.account.name}\nCode: ${code}\n\nUse this code on the sign-in screen ("I forgot my password") to set a new password.\nKeep it somewhere safe. Anyone with this code can reset the password of this account on this PC.\n`;
    const r = await saveBytes({ defaultName: `ResumeForge recovery code - ${result.account.name}.txt`, data: new TextEncoder().encode(text).buffer as ArrayBuffer, filters: [{ name: 'Text file', extensions: ['txt'] }] });
    if (r.saved) setSaved(true);
  };
  useEffect(() => { if (saved) ref.current?.focus(); }, [saved]);
  return (
    <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -12 }} transition={{ duration: 0.45, ease: EASE }} className="w-full max-w-[440px]">
      <GlassPanel className="max-w-[440px]">
        <div className="grid gap-4">
          <div className="flex items-center gap-3">
            <Avatar account={result.account} size="md" />
            <div>
              <h1 className="font-display text-lg font-semibold">{reason === 'created' ? `Welcome, ${result.account.name.split(' ')[0]}` : 'Password changed'}</h1>
              <p className="text-xs text-white/70">{reason === 'created' && result.importedExistingData ? 'Your existing data has moved into this account.' : 'Your account is ready.'}</p>
            </div>
          </div>
          <div>
            <h2 className="flex items-center gap-2 font-semibold"><Lock className="size-4" /> Save your recovery code</h2>
            <p className="mt-1 text-sm text-white/75">If you forget your password, this code is the only way back in — there is no online reset. {reason === 'recovered' && 'Your old code no longer works.'}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/15 bg-black/25 p-4 font-mono text-[15px] tracking-[0.12em]" aria-label="Recovery code">
            {groups.map((g, i) => <span key={i} className="text-center">{g}</span>)}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" className="flex-1 bg-white/10 text-white hover:bg-white/15" onClick={copy}>{copied ? <Check /> : <Copy />} {copied ? 'Copied' : 'Copy'}</Button>
            <Button type="button" variant="ghost" className="flex-1 bg-white/10 text-white hover:bg-white/15" onClick={() => void download()}><Download /> Save as file</Button>
          </div>
          <label className="flex items-center gap-2 text-sm text-white/85">
            <input type="checkbox" checked={saved} onChange={(e) => setSaved(e.target.checked)} className="size-4 accent-[var(--sys-accent)]" /> I saved my recovery code somewhere safe
          </label>
          <Button ref={ref} type="button" disabled={!saved} onClick={onContinue} className="bg-[var(--sys-accent)] text-white hover:bg-[var(--sys-accent)]/90">Continue <ArrowRight /></Button>
        </div>
      </GlassPanel>
    </motion.div>
  );
}

