import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { AppWindow, BookOpen, Bot, CircleUserRound, Copy, Cpu, FileText, GraduationCap, HardDrive, Info, KeyRound, Lock, Monitor, Moon, Palette, RotateCcw, Sun, Timer, Trash2, UserRound, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { DEFAULT_AI_SETTINGS, TEMPLATE_LIST, type AccountSummary, type AISettings, type LocalAIStatus } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app';
import { useTheme } from '@/lib/theme';
import { bridge } from '@/lib/bridge';
import { cn } from '@/lib/utils';
import { LogoMark } from '@/components/brand/Logo';
import { Avatar, AVATAR_GRADIENTS, avatarStyle } from '@/components/account/Avatar';
import { SettingsExpander, SettingsGroup, SettingsRow } from '@/components/ui/settings';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Field, Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';
import { AIStatusDetails } from '@/components/ai/AIStatus';
import { ModelList, OllamaSetup, recommendedModel } from '@/components/ai/ModelManager';
import { PrivacyCenter } from '@/components/privacy/PrivacyCenter';
import { ProviderChoice } from '@/components/ai/OnlineMode';

const PRIMARY_OPTIONS = [
  { value: 'qwen3:4b', label: 'Qwen3 4B', hint: 'Recommended primary model' },
  { value: 'qwen2.5:3b', label: 'Qwen2.5 3B', hint: 'Alternative for 4 GB GPUs' },
];
const FALLBACK_OPTIONS = [
  { value: 'qwen2.5:1.5b', label: 'Qwen2.5 1.5B', hint: 'Recommended lightweight model' },
  { value: 'qwen3:1.7b', label: 'Qwen3 1.7B', hint: 'Alternative lightweight model' },
  { value: 'qwen2.5:0.5b', label: 'Qwen2.5 0.5B', hint: 'Very low-memory computers' },
];

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start justify-between gap-4 rounded-lg border p-3 text-sm">
      <span><span className="font-medium">{label}</span>{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={label} />
    </label>
  );
}

function AISettingsCard() {
  const { ai, setAI } = useApp();
  const [s, setS] = useState<AISettings>(ai?.settings ?? DEFAULT_AI_SETTINGS);
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (ai?.settings) setS(ai.settings); }, [ai?.settings]);
  const set = <K extends keyof AISettings>(k: K, v: AISettings[K]) => setS((x) => ({ ...x, [k]: v }));
  const save = async () => {
    setSaving(true);
    try {
      const r = await api<{ ai: LocalAIStatus }>('/ai/settings', { method: 'PUT', body: s });
      setAI(r.ai);
      toast.success('AI settings saved');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Wand2 className="size-4" /> AI behaviour</CardTitle><CardDescription>{s.provider === 'cloud' ? `Applies to Online mode (${ai?.online.providerLabel ?? 'your provider'}) and Local AI.` : 'All AI runs through Ollama on this computer.'}</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {ai?.localAvailable && (
            <>
              <Field label="Primary local model"><Select value={s.primaryModel} onValueChange={(v) => set('primaryModel', v)} ariaLabel="Primary model" options={PRIMARY_OPTIONS} /></Field>
              <Field label="Lightweight local model"><Select value={s.fallbackModel} onValueChange={(v) => set('fallbackModel', v)} ariaLabel="Fallback model" options={FALLBACK_OPTIONS} /></Field>
            </>
          )}
          <Field label={`Temperature: ${s.temperature.toFixed(1)}`} hint="Lower = more consistent, factual rewrites. 0.2 is recommended.">
            <input type="range" min={0} max={1} step={0.1} value={s.temperature} onChange={(e) => set('temperature', Number(e.target.value))} aria-label="Temperature" className="accent-[var(--primary)]" />
          </Field>
          <Field label="Response length">
            <Select value={s.responseLength} onValueChange={(v) => set('responseLength', v as AISettings['responseLength'])} ariaLabel="Response length"
              options={[{ value: 'concise', label: 'Concise', hint: 'Fastest' }, { value: 'standard', label: 'Standard' }, { value: 'detailed', label: 'Detailed', hint: 'Slower' }]} />
          </Field>
        </div>
        {ai?.localAvailable && (
          <>
            <Toggle checked={s.lightweightMode} onChange={(v) => set('lightweightMode', v)} label="Always use the lightweight model" hint="Faster responses on any computer, slightly lower quality." />
            <Toggle checked={s.allowPrimaryOnCpu} onChange={(v) => set('allowPrimaryOnCpu', v)} label="Allow the primary model without a GPU" hint="Only used on computers with 16 GB+ RAM and 8+ CPU threads. Responses can take a minute." />
            <Toggle checked={s.autoStartOllama} onChange={(v) => set('autoStartOllama', v)} label="Start Ollama automatically" hint="When an AI feature is used and Ollama is installed but not running." />
          </>
        )}
        <div><Button onClick={save} loading={saving}>Save AI settings</Button></div>
      </CardContent>
    </Card>
  );
}

function HardwareCard() {
  const { ai } = useApp();
  const h = ai?.hardware;
  const gb = (mb: number | null | undefined) => (mb ? `${(mb / 1024).toFixed(1)} GB` : 'Unknown');
  const rows: Array<[string, string]> = h
    ? [
        ['Processor', h.cpu],
        ['CPU cores / threads', `${h.cores} / ${h.threads}`],
        ['Memory (RAM)', `${gb(h.ramMb)} total · ${gb(h.freeRamMb)} free`],
        ['Graphics', h.gpu ? `${h.gpu}${h.integratedOnly ? ' (integrated)' : ''}` : 'No dedicated GPU detected'],
        ['Video memory', h.vramMb ? gb(h.vramMb) : '—'],
        ['Acceleration', ai?.active ? (ai.active.acceleration === 'gpu' ? 'GPU' : ai.active.acceleration === 'cpu' ? 'CPU' : 'Detecting…') : '—'],
        ['Operating system', h.os],
      ]
    : [];
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Cpu className="size-4" /> Hardware</CardTitle><CardDescription>Detected on this computer and used to choose the AI model. Nothing is sent anywhere.</CardDescription></CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <dl className="grid gap-1.5 sm:grid-cols-[200px_1fr]">
          {rows.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}
        </dl>
        {ai && <p className="rounded-lg bg-muted p-3 text-muted-foreground">Recommended model for this computer: <span className="font-medium text-foreground">{recommendedModel(ai)}</span>. {ai.active?.reason}</p>}
      </CardContent>
    </Card>
  );
}

function ResumeDefaults() {
  const { profile, updateProfile } = useApp();
  const p = profile?.preferences ?? {};
  const [tpl, setTpl] = useState(p.defaultTemplate ?? 'classic');
  const [paper, setPaper] = useState<'A4' | 'LETTER'>(p.paper ?? 'A4');
  const [margins, setMargins] = useState<'narrow' | 'normal' | 'wide'>(p.margins ?? 'normal');
  const [font, setFont] = useState<'template' | 'sans' | 'serif'>(p.font ?? 'template');
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    try {
      await updateProfile({ preferences: { defaultTemplate: tpl, paper, margins, font } });
      toast.success('Resume defaults saved — they apply to new and imported resumes.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSaving(false);
    }
  };
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><FileText className="size-4" /> Resume defaults</CardTitle><CardDescription>Used for new and imported resumes. Every option is ATS-safe; you can change them per resume in the builder.</CardDescription></CardHeader>
      <CardContent className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default template"><Select value={tpl} onValueChange={setTpl} ariaLabel="Default template" options={TEMPLATE_LIST.map((t) => ({ value: t.id, label: t.name }))} /></Field>
          <Field label="Page size"><Select value={paper} onValueChange={(v) => setPaper(v as 'A4' | 'LETTER')} ariaLabel="Page size" options={[{ value: 'A4', label: 'A4' }, { value: 'LETTER', label: 'US Letter' }]} /></Field>
          <Field label="Margins"><Select value={margins} onValueChange={(v) => setMargins(v as typeof margins)} ariaLabel="Margins" options={[{ value: 'narrow', label: 'Narrow (0.5 in)' }, { value: 'normal', label: 'Normal (0.75 in)' }, { value: 'wide', label: 'Wide (1 in)' }]} /></Field>
          <Field label="Font"><Select value={font} onValueChange={(v) => setFont(v as typeof font)} ariaLabel="Font" options={[{ value: 'template', label: 'Template default' }, { value: 'sans', label: 'Sans-serif (Helvetica/Arial)' }, { value: 'serif', label: 'Serif (Times)' }]} /></Field>
        </div>
        <div><Button onClick={save} loading={saving}>Save resume defaults</Button></div>
      </CardContent>
    </Card>
  );
}

const AUTO_LOCK = [
  { value: '0', label: 'Never' },
  { value: '5', label: 'After 5 minutes' },
  { value: '15', label: 'After 15 minutes' },
  { value: '30', label: 'After 30 minutes' },
  { value: '60', label: 'After 1 hour' },
];

function RecoveryCodeNote({ code }: { code: string }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); toast.success('Recovery code copied'); } catch { toast.error('Could not copy — write it down instead.'); }
  };
  return (
    <div role="status" className="grid gap-2 rounded-lg border border-warning/30 bg-warning/8 p-3 text-sm">
      <div className="font-semibold">Your new recovery code</div>
      <div className="font-mono text-[15px] tracking-[0.12em]">{code}</div>
      <p className="text-xs text-muted-foreground">Save it somewhere safe — it is the only way to reset a forgotten password. Your old code no longer works.</p>
      <div><Button size="xs" variant="outline" onClick={copy}><Copy /> Copy</Button></div>
    </div>
  );
}

function AccountSection() {
  const { account, setAccount, profile, updateProfile, lock } = useApp();
  const [name, setName] = useState(account?.name ?? '');
  const [savingName, setSavingName] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [next2, setNext2] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [delPw, setDelPw] = useState('');
  const [delConfirm, setDelConfirm] = useState('');
  const [delBusy, setDelBusy] = useState(false);
  if (!account) return null;

  const update = async (patch: { name?: string; avatar?: number }) => {
    const r = await api<{ account: AccountSummary }>('/accounts/current', { method: 'PUT', body: patch });
    setAccount(r.account);
    return r.account;
  };
  const saveName = async () => {
    setSavingName(true);
    try { await update({ name }); toast.success('Account name changed'); } catch (e) { toast.error(errorMessage(e)); } finally { setSavingName(false); }
  };
  const changePw = async () => {
    setPwBusy(true);
    try {
      const r = await api<{ recoveryCode: string }>('/accounts/current/password', { body: { currentPassword: cur, newPassword: next } });
      setNewCode(r.recoveryCode);
      setCur(''); setNext(''); setNext2('');
      toast.success('Password changed');
    } catch (e) { toast.error(errorMessage(e)); } finally { setPwBusy(false); }
  };
  const remove = async () => {
    setDelBusy(true);
    try {
      await api('/accounts/current', { method: 'DELETE', body: { password: delPw, confirm: 'DELETE' } });
      toast.success('Account and all its data deleted');
      await lock({ chooseAccount: true });
    } catch (e) { toast.error(errorMessage(e)); setDelBusy(false); }
  };
  const autoLock = String(profile?.preferences.autoLockMinutes ?? 0);

  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center gap-5 rounded-xl border bg-card p-5">
        <Avatar account={account} size="lg" />
        <div className="min-w-0 flex-1">
          <div className="font-display text-xl font-semibold">{account.name}</div>
          <div className="flex items-center gap-1.5 text-sm text-muted-foreground"><HardDrive className="size-3.5" /> Local account · created {new Date(account.createdAt).toLocaleDateString()}</div>
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs text-muted-foreground">Colour</span>
          <div className="flex gap-1.5" role="radiogroup" aria-label="Account colour">
            {AVATAR_GRADIENTS.map((_, i) => (
              <button key={i} type="button" role="radio" aria-checked={account.avatar === i} aria-label={`Colour ${i + 1}`} onClick={() => void update({ avatar: i }).catch((e) => toast.error(errorMessage(e)))}
                className={cn('size-6 rounded-full transition-transform hover:scale-110', account.avatar === i && 'ring-2 ring-foreground ring-offset-2 ring-offset-card')} style={avatarStyle(i)} />
            ))}
          </div>
        </div>
      </div>

      <SettingsGroup title="Sign-in">
        <SettingsRow icon={UserRound} title="Account name" description="Shown on the sign-in screen.">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={40} aria-label="Account name" className="w-48" />
          <Button size="sm" variant="outline" onClick={saveName} loading={savingName} disabled={!name.trim() || name.trim() === account.name}>Rename</Button>
        </SettingsRow>
        <SettingsExpander icon={KeyRound} title="Password" description="Change your password. You get a new recovery code.">
          <div className="grid max-w-md gap-3">
            <Field label="Current password"><Input type="password" value={cur} onChange={(e) => setCur(e.target.value)} autoComplete="current-password" /></Field>
            <Field label="New password" hint="At least 8 characters."><Input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" /></Field>
            <Field label="Confirm new password"><Input type="password" value={next2} onChange={(e) => setNext2(e.target.value)} aria-invalid={next2.length > 0 && next !== next2} autoComplete="new-password" /></Field>
            <div><Button onClick={changePw} loading={pwBusy} disabled={!cur || next.length < 8 || next !== next2}>Change password</Button></div>
            {newCode && <RecoveryCodeNote code={newCode} />}
          </div>
        </SettingsExpander>
        <SettingsRow icon={Timer} title="Lock automatically" description="Locks the app after this much time without activity. Your work is saved first.">
          <Select value={autoLock} onValueChange={(v) => void updateProfile({ preferences: { autoLockMinutes: Number(v) } }).then(() => toast.success('Saved')).catch((e) => toast.error(errorMessage(e)))} ariaLabel="Lock automatically" options={AUTO_LOCK} />
        </SettingsRow>
        <SettingsRow icon={Lock} title="Lock now" description="Back to the sign-in screen. Shortcut: Ctrl+L.">
          <Button size="sm" variant="outline" onClick={() => void lock()}>Lock</Button>
        </SettingsRow>
      </SettingsGroup>

      <SettingsGroup title="Danger zone">
        <SettingsExpander icon={Trash2} title={<span className="text-danger">Delete this account</span>} description="Deletes the account and everything in it from this PC: resumes, jobs, analyses, files, API keys.">
          <div className="grid max-w-md gap-3">
            <Field label="Your password"><Input type="password" value={delPw} onChange={(e) => setDelPw(e.target.value)} autoComplete="current-password" /></Field>
            <Field label='Type "DELETE" to confirm'><Input value={delConfirm} onChange={(e) => setDelConfirm(e.target.value)} /></Field>
            <div><Button variant="destructive" onClick={remove} loading={delBusy} disabled={!delPw || delConfirm !== 'DELETE'}>Delete account permanently</Button></div>
          </div>
        </SettingsExpander>
      </SettingsGroup>
    </div>
  );
}

function PersonalSection() {
  const { profile, updateProfile } = useApp();
  const [name, setName] = useState(profile?.fullName ?? '');
  const [saving, setSaving] = useState(false);
  const studentMode = profile?.preferences.studentMode ?? 'auto';
  const save = async () => {
    setSaving(true);
    try { await updateProfile({ fullName: name }); toast.success('Saved'); } catch (e) { toast.error(errorMessage(e)); } finally { setSaving(false); }
  };
  return (
    <SettingsGroup title="You">
      <SettingsRow icon={UserRound} title="Your name" description="Used in new resumes and in the welcome message.">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} aria-label="Your name" className="w-56" />
        <Button size="sm" variant="outline" onClick={save} loading={saving} disabled={name === (profile?.fullName ?? '')}>Save</Button>
      </SettingsRow>
      <SettingsRow icon={GraduationCap} title="Student / fresh graduate mode" description="Values projects, internships, coursework and education for entry-level roles instead of years of experience.">
        <Select value={studentMode} onValueChange={(v) => void updateProfile({ preferences: { studentMode: v as 'auto' | 'on' | 'off' } }).then(() => toast.success('Saved')).catch((e) => toast.error(errorMessage(e)))} ariaLabel="Student mode"
          options={[{ value: 'auto', label: 'Automatic', hint: 'Detected from your resume' }, { value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
      </SettingsRow>
    </SettingsGroup>
  );
}

function AppearanceSection() {
  const { theme, setTheme } = useTheme();
  return (
    <div className="grid gap-6">
      <SettingsGroup title="Theme">
        <div className="grid grid-cols-3 gap-3 rounded-lg border bg-card p-4" role="radiogroup" aria-label="Theme">
          {([['light', Sun, 'Light'], ['dark', Moon, 'Dark'], ['system', Monitor, 'Use Windows setting']] as const).map(([t, Icon, label]) => (
            <button key={t} type="button" role="radio" aria-checked={theme === t} onClick={() => setTheme(t)} className={cn('group grid gap-2 rounded-lg p-1.5 text-left text-sm transition-colors hover:bg-[var(--nav-hover)]', theme === t && 'bg-[var(--nav-selected)]')}>
              <ThemePreview kind={t} active={theme === t} />
              <span className="flex items-center gap-1.5 px-1"><Icon className="size-3.5 text-muted-foreground" /> {label}</span>
            </button>
          ))}
        </div>
      </SettingsGroup>
      <SettingsGroup title="Colour">
        <SettingsRow icon={Palette} title="Accent colour" description={bridge().desktop ? 'Follows your Windows accent colour (Settings → Personalisation → Colours).' : 'Windows blue (the desktop app follows your Windows accent colour).'}>
          <span className="size-6 rounded-full border" style={{ background: 'var(--sys-accent)' }} aria-hidden />
        </SettingsRow>
        {bridge().desktop && (
          <SettingsRow icon={AppWindow} title="Window material" description={bridge().mica ? 'Mica — the window picks up your desktop wallpaper colours (Windows 11).' : 'Solid — Mica needs Windows 11 version 22H2 or later.'} />
        )}
      </SettingsGroup>
    </div>
  );
}

function ThemePreview({ kind, active }: { kind: 'light' | 'dark' | 'system'; active: boolean }) {
  const pane = (dark: boolean) => (
    <div className={cn('flex h-full flex-1 gap-1 p-1.5', dark ? 'bg-[#202020]' : 'bg-[#f3f3f3]')}>
      <div className="grid w-1/4 content-start gap-1">{[0, 1, 2].map((i) => <div key={i} className={cn('h-1.5 rounded-full', dark ? 'bg-white/25' : 'bg-black/15', i === 0 && 'bg-[var(--sys-accent)]')} />)}</div>
      <div className={cn('flex-1 rounded-sm', dark ? 'bg-[#2b2b2b]' : 'bg-white')} />
    </div>
  );
  return (
    <div className={cn('flex h-20 overflow-hidden rounded-md border-2 transition-colors', active ? 'border-primary' : 'border-transparent')}>
      {kind === 'system' ? (<>{pane(false)}{pane(true)}</>) : pane(kind === 'dark')}
    </div>
  );
}

function AboutSection() {
  const { config, signOut } = useApp();
  return (
    <div className="grid gap-6">
      <div className="flex items-center gap-4 rounded-xl border bg-card p-5">
        <LogoMark className="size-12" />
        <div>
          <div className="font-display text-lg font-semibold">ResumeForge AI</div>
          <div className="text-sm text-muted-foreground">Version {config?.version ?? '—'} · {config?.edition === 'web' ? 'Web edition' : 'Windows desktop app'}</div>
        </div>
      </div>
      <SettingsGroup title="Help">
        <SettingsRow icon={BookOpen} title="How scoring works" description="ATS Readiness, quality and job match, explained."><Button size="sm" variant="outline" asChild><Link to="/help">Open</Link></Button></SettingsRow>
        <SettingsRow icon={RotateCcw} title="First-time setup" description="Run the setup wizard again (AI choice, models)."><Button size="sm" variant="outline" asChild><Link to="/setup">Run setup</Link></Button></SettingsRow>
        {config?.edition === 'web' && <SettingsRow icon={Lock} title="Sign out of this browser"><Button size="sm" variant="outline" onClick={signOut}>Sign out</Button></SettingsRow>}
      </SettingsGroup>
    </div>
  );
}

type SectionId = 'account' | 'general' | 'appearance' | 'ai' | 'hardware' | 'privacy' | 'resume' | 'about';

export default function Settings() {
  const { ai, account, config } = useApp();
  const [params, setParams] = useSearchParams();
  const sections: Array<{ id: SectionId; label: string; icon: typeof Bot; show: boolean }> = [
    { id: 'account', label: 'Account', icon: CircleUserRound, show: Boolean(config?.accounts.enabled && account) },
    { id: 'general', label: 'Personal', icon: UserRound, show: true },
    { id: 'appearance', label: 'Appearance', icon: Palette, show: true },
    { id: 'ai', label: 'AI & API keys', icon: Bot, show: true },
    { id: 'hardware', label: 'Hardware', icon: Cpu, show: ai?.localAvailable !== false },
    { id: 'privacy', label: 'Privacy & data', icon: Lock, show: true },
    { id: 'resume', label: 'Resume defaults', icon: FileText, show: true },
    { id: 'about', label: 'About', icon: Info, show: true },
  ];
  const visible = sections.filter((s) => s.show);
  const requested = params.get('tab') as SectionId | null;
  const tab: SectionId = visible.some((s) => s.id === requested) ? requested! : visible[0].id;
  const current = visible.find((s) => s.id === tab)!;

  return (
    <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
      <aside className="grid content-start gap-4 lg:sticky lg:top-0">
        <h1 className="font-display text-[28px] font-semibold leading-tight">Settings</h1>
        {account && (
          <button type="button" onClick={() => setParams({ tab: 'account' }, { replace: true })} className="flex items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-[var(--nav-hover)]">
            <Avatar account={account} size="md" />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">{account.name}</div>
              <div className="text-xs text-muted-foreground">Local account</div>
            </div>
          </button>
        )}
        <nav aria-label="Settings sections" className="grid gap-0.5">
          {visible.map((s) => {
            const active = s.id === tab;
            return (
              <button key={s.id} type="button" onClick={() => setParams({ tab: s.id }, { replace: true })} aria-current={active ? 'page' : undefined}
                className={cn('relative flex h-9 items-center gap-3 rounded-md px-3 text-left text-[13.5px] transition-colors', active ? 'bg-[var(--nav-selected)] font-medium' : 'hover:bg-[var(--nav-hover)]')}>
                {active && <motion.span layoutId="settings-pill" className="absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-full bg-primary" transition={{ type: 'spring', stiffness: 520, damping: 38 }} />}
                <s.icon className={cn('size-4', active ? 'text-primary' : 'text-foreground/70')} /> {s.label}
              </button>
            );
          })}
        </nav>
      </aside>

      <section key={tab} className="animate-enter grid min-w-0 content-start gap-5">
        <h2 className="font-display text-2xl font-semibold">{current.label}</h2>
        {tab === 'account' && <AccountSection />}
        {tab === 'general' && <PersonalSection />}
        {tab === 'appearance' && <AppearanceSection />}
        {tab === 'ai' && (
          <div className="grid gap-6">
            <SettingsGroup title="Where AI runs">
              <div className="rounded-lg border bg-card p-4"><ProviderChoice /></div>
            </SettingsGroup>
            <SettingsGroup title="Status">
              <div className="rounded-lg border bg-card p-4"><AIStatusDetails /></div>
            </SettingsGroup>
            <LocalCards />
            <AISettingsCard />
          </div>
        )}
        {tab === 'hardware' && <HardwareCard />}
        {tab === 'privacy' && <PrivacyCenter />}
        {tab === 'resume' && <ResumeDefaults />}
        {tab === 'about' && <AboutSection />}
      </section>
    </div>
  );
}

function LocalCards() {
  const { ai } = useApp();
  if (!ai?.localAvailable) return null;
  return (
    <>
      <Card>
        <CardHeader><CardTitle>Ollama</CardTitle><CardDescription>The local runtime for AI models{ai.provider === 'cloud' ? ' — used when you switch back to Local AI, or when Online AI is unreachable.' : '.'}</CardDescription></CardHeader>
        <CardContent><OllamaSetup /></CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Local models</CardTitle><CardDescription>Download once (internet needed). Afterwards everything works offline.</CardDescription></CardHeader>
        <CardContent><ModelListWithRecommendation /></CardContent>
      </Card>
    </>
  );
}

function ModelListWithRecommendation() {
  const { ai } = useApp();
  return <ModelList recommended={recommendedModel(ai)} />;
}
