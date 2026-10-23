import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Check, Cpu, Gauge, HardDrive, Lock, MemoryStick, MonitorSmartphone, ShieldCheck, WifiOff } from 'lucide-react';
import { toast } from 'sonner';
import type { LocalAIStatus } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { cn } from '@/lib/utils';
import { Logo } from '@/components/brand/Logo';
import { Button } from '@/components/ui/button';
import { TitleBar } from '@/components/layout/TitleBar';
import { motion } from 'framer-motion';
import { Field, Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { ModelList, OllamaSetup, recommendedModel } from '@/components/ai/ModelManager';
import { ProviderChoice } from '@/components/ai/OnlineMode';
import { statusLabel, StatusDot } from '@/components/ai/AIStatus';

const DESKTOP_STEPS = ['Welcome', 'System check', 'Choose AI', 'Download a model', 'Test'] as const;
const WEB_STEPS = ['Welcome', 'Choose AI', 'Test'] as const;
type StepName = (typeof DESKTOP_STEPS)[number];
const gb = (mb: number | null | undefined) => (mb ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : 'Unknown');

function Welcome({ name, setName, student, setStudent, web }: { name: string; setName: (v: string) => void; student: 'auto' | 'on' | 'off'; setStudent: (v: 'auto' | 'on' | 'off') => void; web: boolean }) {
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Welcome to ResumeForge AI</h1>
        <p className="mt-1 text-muted-foreground">{web ? 'Your private, self-hosted ATS resume engineer.' : 'An ATS resume engineer that runs on this computer.'}</p>
      </div>
      <ul className="grid gap-2.5 text-sm">
        {(web ? [
          [Lock, 'Your resumes and job descriptions are stored only on your own ResumeForge server, behind your access code.'],
          [Cpu, 'AI runs on the online provider of your choice (OpenAI, Claude, Gemini, Groq, Mistral …) with your own API key.'],
          [WifiOff, 'For a fully offline, private setup, use the ResumeForge Windows app with Local AI.'],
        ] : [
          [Lock, 'Your resumes and job descriptions are stored only on this computer, in your password-protected local account.'],
          [Cpu, 'AI runs locally with Ollama by default — or, if you choose, online with your own API key from any major AI provider.'],
          [WifiOff, 'With Local AI it works fully offline after setup.'],
          [ShieldCheck, 'Scores are calculated by transparent rules. The AI never invents experience, metrics or skills.'],
        ]).map(([Icon, text], i) => {
          const I = Icon as typeof Lock;
          return <li key={i} className="flex items-start gap-2.5"><I className="mt-0.5 size-4 shrink-0 text-primary" /><span>{text as string}</span></li>;
        })}
      </ul>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your name (optional)"><Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Used on your dashboard" /></Field>
        <Field label="Are you a student or fresh graduate?">
          <Select value={student} onValueChange={(v) => setStudent(v as 'auto' | 'on' | 'off')} ariaLabel="Student mode"
            options={[{ value: 'auto', label: 'Decide from my resume' }, { value: 'on', label: 'Yes — student mode', hint: 'Projects & internships count more' }, { value: 'off', label: 'No' }]} />
        </Field>
      </div>
    </div>
  );
}

function SystemCheck({ ai }: { ai: LocalAIStatus | null }) {
  const rec = recommendedModel(ai);
  const h = ai?.hardware;
  const rows = [
    { icon: Cpu, label: 'Processor', value: h ? `${h.cpu} · ${h.cores} cores / ${h.threads} threads` : 'Checking…' },
    { icon: MemoryStick, label: 'Memory', value: h ? `${gb(h.ramMb)} (${gb(h.freeRamMb)} free)` : 'Checking…' },
    { icon: MonitorSmartphone, label: 'Graphics', value: h ? (h.gpu ? `${h.gpu}${h.vramMb ? ` · ${gb(h.vramMb)} video memory` : ''}${h.integratedOnly ? ' (integrated)' : ''}` : 'No dedicated GPU detected') : 'Checking…' },
    { icon: HardDrive, label: 'System', value: h?.os ?? 'Checking…' },
  ];
  return (
    <div className="grid gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">System check</h1>
        <p className="mt-1 text-muted-foreground">ResumeForge picks the AI model that runs well on this computer.</p>
      </div>
      <dl className="grid gap-2 text-sm">
        {rows.map((r) => (
          <div key={r.label} className="grid grid-cols-[20px_110px_1fr] items-start gap-2 rounded-lg border p-3">
            <r.icon className="mt-0.5 size-4 text-muted-foreground" />
            <dt className="text-muted-foreground">{r.label}</dt>
            <dd>{r.value}</dd>
          </div>
        ))}
      </dl>
      {ai && (
        <div className="rounded-lg border border-primary/30 bg-accent/40 p-3 text-sm">
          <div className="font-medium">Recommended: {rec === ai.settings.primaryModel ? 'Qwen3 4B (primary)' : 'Qwen2.5 1.5B (lightweight)'}</div>
          <div className="text-muted-foreground">
            {rec === ai.settings.primaryModel
              ? 'Your graphics card has enough memory for the higher-quality model. The lightweight model is a good backup.'
              : 'Without a GPU with 5 GB+ video memory, the lightweight model keeps responses fast. You can still download the primary model and enable it in Settings.'}
          </div>
        </div>
      )}
    </div>
  );
}

export default function Setup() {
  const { ai, profile, updateProfile, setAI, refreshAI, config } = useApp();
  const STEPS: readonly StepName[] = config?.edition === 'web' ? WEB_STEPS : DESKTOP_STEPS;
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [name, setName] = useState(profile?.fullName ?? '');
  const [student, setStudent] = useState<'auto' | 'on' | 'off'>(profile?.preferences.studentMode ?? 'auto');
  const [testing, setTesting] = useState(false);
  const [tested, setTested] = useState<{ ok: boolean; text: string } | null>(null);
  const [finishing, setFinishing] = useState(false);

  useEffect(() => { void refreshAI(true); }, [refreshAI]);

  const test = async () => {
    setTesting(true);
    try {
      const r = await api<{ ok: boolean; model?: string; ms?: number; error?: string; ai: LocalAIStatus }>('/ai/test', { body: {} });
      setAI(r.ai);
      setTested(r.ok ? { ok: true, text: `The local AI answered in ${((r.ms ?? 0) / 1000).toFixed(1)} seconds using ${r.model}.` } : { ok: false, text: r.error ?? 'The local AI did not answer.' });
    } catch (e) {
      setTested({ ok: false, text: errorMessage(e) });
    } finally {
      setTesting(false);
    }
  };

  const finish = async () => {
    setFinishing(true);
    try {
      await updateProfile({ fullName: name.trim() || undefined, preferences: { studentMode: student, setupComplete: true } });
      navigate('/', { replace: true });
    } catch (e) {
      toast.error(errorMessage(e));
      setFinishing(false);
    }
  };

  const ready = aiAvailable(ai);
  const s = statusLabel(ai);

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <aside className="hidden w-72 shrink-0 flex-col gap-8 px-8 pb-6 pt-4 md:flex">
          <div className="grid gap-1">
            <Logo />
            <p className="mt-3 text-sm text-muted-foreground">Let’s get ResumeForge ready. It takes about two minutes.</p>
          </div>
          <ol className="relative grid gap-1" aria-label="Setup steps">
            {STEPS.map((label, i) => (
              <li key={label} className="relative flex items-center gap-3 py-2 text-sm" aria-current={i === step ? 'step' : undefined}>
                {i < STEPS.length - 1 && <span aria-hidden className={cn('absolute left-[11px] top-[30px] h-[calc(100%-14px)] w-px', i < step ? 'bg-primary' : 'bg-border')} />}
                <span className={cn('relative z-10 flex size-6 items-center justify-center rounded-full border text-xs font-semibold tabular-nums transition-all duration-300', i === step ? 'border-primary bg-primary text-primary-foreground shadow-[0_0_0_4px_color-mix(in_oklab,var(--color-primary)_18%,transparent)]' : i < step ? 'border-primary bg-primary/10 text-primary' : 'bg-card text-muted-foreground')}>
                  {i < step ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cn('transition-colors', i === step ? 'font-semibold text-foreground' : i < step ? 'text-foreground/80' : 'text-muted-foreground')}>{label}</span>
              </li>
            ))}
          </ol>
          <div className="mt-auto">
            <Button variant="ghost" size="sm" onClick={finish} disabled={finishing}>Skip setup — I’ll do it later</Button>
          </div>
        </aside>
        <main className="flex min-w-0 flex-1 flex-col rounded-tl-xl border-l border-t bg-layer">
          <div className="min-h-0 flex-1 overflow-y-auto scrollbar-thin">
            <div className="mx-auto w-full max-w-2xl px-6 py-10">
              <div className="mb-6 text-xs font-medium uppercase tracking-wider text-muted-foreground md:hidden">Step {step + 1} of {STEPS.length} · {STEPS[step]}</div>
              <motion.div key={step} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4, ease: [0.1, 0.9, 0.2, 1] }}>

            {STEPS[step] === 'Welcome' && <Welcome name={name} setName={setName} student={student} setStudent={setStudent} web={config?.edition === 'web'} />}
            {STEPS[step] === 'System check' && <SystemCheck ai={ai} />}
            {STEPS[step] === 'Choose AI' && (
              <div className="grid gap-5">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight">Choose how AI runs</h1>
                  <p className="mt-1 text-muted-foreground">{config?.edition === 'web' ? 'This site uses the online AI provider of your choice with your own API key.' : 'Local AI keeps everything on this computer (Ollama). Online mode uses your own API key from any major provider — no installs, needs internet.'}</p>
                </div>
                <ProviderChoice />
                {ai?.provider !== 'cloud' && ai?.localAvailable && <OllamaSetup />}
              </div>
            )}
            {STEPS[step] === 'Download a model' && (
              <div className="grid gap-5">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight">{ai?.provider === 'cloud' ? 'Nothing to download' : 'Download a model'}</h1>
                  <p className="mt-1 text-muted-foreground">{ai?.provider === 'cloud' ? 'Online mode runs on your provider’s servers with your key. You can still download a local model later in Settings → AI.' : 'Internet is needed only during setup. Downloads go through Ollama from its official model library.'}</p>
                </div>
                {ai?.provider !== 'cloud' && <ModelList recommended={recommendedModel(ai)} />}
              </div>
            )}
            {STEPS[step] === 'Test' && (
              <div className="grid gap-5">
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight">{ai?.provider === 'cloud' ? 'Test the AI' : 'Test the local AI'}</h1>
                  <p className="mt-1 text-muted-foreground">{ai?.provider === 'cloud' ? `A tiny request checks that ${ai.online.providerLabel ?? 'your provider'} answers with your key.` : 'A tiny request checks that the model loads and answers on this computer.'}</p>
                </div>
                <div className="flex items-center gap-2 text-sm"><StatusDot tone={s.tone} /> {s.label}{ai?.active ? ` — ${ai.active.label}` : ''}</div>
                <div className="flex flex-wrap gap-2">
                  <Button onClick={test} loading={testing} disabled={!ready}><Gauge /> Run test</Button>
                </div>
                {!ready && <p className="text-sm text-muted-foreground">{ai?.provider === 'cloud' ? 'Add an API key first' : 'Install Ollama and download a model first'} — or finish now and set up AI later in Settings. Scoring, matching and rule-based suggestions work without AI.</p>}
                {tested && <p className={cn('rounded-lg border p-3 text-sm', tested.ok ? 'border-success/30 text-success' : 'border-danger/30 text-danger')}>{tested.text}</p>}
              </div>
            )}
          
              </motion.div>
            </div>
          </div>
          <div className="flex items-center justify-between border-t bg-card/60 px-6 py-3">
            <Button variant="outline" onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0}><ArrowLeft /> Back</Button>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground tabular-nums max-sm:hidden">{step + 1} / {STEPS.length}</span>
              {step < STEPS.length - 1 ? (
                <Button onClick={() => setStep((s) => s + 1)}>Continue <ArrowRight /></Button>
              ) : (
                <Button onClick={finish} loading={finishing}><Check /> Finish setup</Button>
              )}
            </div>
          </div>
        </main>
      </div>
    </div>
  );
}
