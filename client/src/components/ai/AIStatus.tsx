import { useState } from 'react';
import { Link } from 'react-router-dom';
import * as Popover from '@radix-ui/react-popover';
import { Cloud, Cpu, Gauge, Lock, MonitorCog, Play, RefreshCw, WifiOff, X, Zap } from 'lucide-react';
import { toast } from 'sonner';
import type { LocalAIStatus } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { aiAvailable, useApp } from '@/lib/app';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

export const AI_UNAVAILABLE = 'Local AI unavailable. Please start Ollama or check your local model installation.';
export const LIGHTWEIGHT_NOTICE = 'Switched to Lightweight AI mode because your system could not efficiently run the primary model.';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'muted';

export function statusLabel(ai: LocalAIStatus | null): { label: string; tone: Tone; detail: string } {
  switch (ai?.state) {
    case 'ready':
      return { label: 'Local AI Ready', tone: 'success', detail: `${ai.active?.label ?? 'Primary model'} is running on this computer.` };
    case 'lightweight':
      return { label: 'Lightweight AI mode', tone: 'info', detail: `${ai.active?.label ?? 'Lightweight model'} is running on this computer.` };
    case 'online':
      return { label: `Online AI · ${ai.online.providerLabel ?? 'your provider'}`, tone: 'info', detail: `${ai.online.model} with your API key. AI requests go to ${ai.online.providerLabel ?? 'your provider'}.` };
    case 'online_not_configured':
      return { label: 'Online mode: add API key', tone: 'warning', detail: 'Add an API key from any AI provider in Settings → AI, or switch back to Local AI.' };
    case 'online_error':
      return { label: 'Online AI error', tone: 'danger', detail: ai.online.lastError ?? 'The last online AI request failed.' };
    case 'no_model':
      return { label: 'No AI model', tone: 'warning', detail: 'Ollama is running but no ResumeForge model is downloaded yet.' };
    case 'not_installed':
      return { label: 'Local AI not installed', tone: 'danger', detail: AI_UNAVAILABLE };
    case 'not_running':
      return { label: 'Local AI unavailable', tone: 'danger', detail: AI_UNAVAILABLE };
    default:
      return { label: 'Checking local AI…', tone: 'muted', detail: 'Checking Ollama on this computer.' };
  }
}

const DOT: Record<Tone, string> = {
  success: 'bg-success',
  warning: 'bg-warning',
  danger: 'bg-danger',
  info: 'bg-info',
  muted: 'bg-muted-foreground/50',
};

export function StatusDot({ tone, className }: { tone: Tone; className?: string }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', DOT[tone], className)} />;
}

const ACCEL: Record<string, string> = { gpu: 'GPU acceleration', cpu: 'CPU', unknown: 'Detecting…' };
const gb = (mb: number | null | undefined) => (mb ? `${(mb / 1024).toFixed(mb >= 10240 ? 0 : 1)} GB` : '—');

/** Model / mode / hardware details with the actions that fix common problems. */
export function AIStatusDetails({ compact = false }: { compact?: boolean }) {
  const { ai, setAI, refreshAI, online } = useApp();
  const [busy, setBusy] = useState<'check' | 'start' | 'test' | null>(null);
  const s = statusLabel(ai);

  const run = async (kind: 'check' | 'start' | 'test') => {
    setBusy(kind);
    try {
      if (kind === 'check') {
        const r = await refreshAI(true);
        if (r) toast[aiAvailable(r) ? 'success' : 'info'](statusLabel(r).label);
      } else if (kind === 'start') {
        const r = await api<{ ok: boolean; ai: LocalAIStatus }>('/ai/start', { body: {} });
        setAI(r.ai);
        if (r.ok) toast.success('Ollama started.');
        else toast.error(r.ai.ollama.installed ? 'Ollama did not start. Open the Ollama app from the Start menu and try again.' : 'Ollama is not installed on this computer. See Settings → Local AI.');
      } else {
        const r = await api<{ ok: boolean; model?: string; ms?: number; error?: string; notice?: string; ai: LocalAIStatus }>('/ai/test', { body: {} });
        setAI(r.ai);
        if (r.ok) toast.success(`AI answered in ${((r.ms ?? 0) / 1000).toFixed(1)} s (${r.model}).`);
        else toast.error(r.error ?? AI_UNAVAILABLE);
        if (r.notice) toast.info(r.notice);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-3 text-sm">
      <div className="flex items-start gap-2">
        <StatusDot tone={s.tone} className="mt-1.5" />
        <div>
          <div className="font-medium">{s.label}</div>
          <div className="text-muted-foreground">{s.detail}</div>
        </div>
      </div>
      {!online && (
        <div className="flex items-center gap-2 rounded-md bg-info/10 px-2.5 py-1.5 text-info">
          <WifiOff className="size-4" /> {ai?.provider === 'cloud' ? 'Offline — Online AI needs internet' : 'Offline Mode — Local AI continues to work'}
        </div>
      )}
      {ai?.provider === 'cloud' && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted-foreground">Provider</dt>
          <dd>{ai.online.providerLabel ?? '—'} (Online mode)</dd>
          <dt className="text-muted-foreground">Model</dt>
          <dd>{ai.online.model}</dd>
          <dt className="text-muted-foreground">API key</dt>
          <dd>{ai.online.configured ? `${ai.online.keyHint} (yours)` : 'Not set'}</dd>
          <dt className="text-muted-foreground">Response time</dt>
          <dd>{ai.latencyMs ? `${(ai.latencyMs / 1000).toFixed(1)} s typical` : '—'}</dd>
          <dt className="text-muted-foreground">Privacy</dt>
          <dd className="flex items-center gap-1"><Cloud className="size-3" /> AI text goes to {ai.online.providerLabel ?? 'your provider'}; your data is stored {ai.localAvailable ? 'on this computer' : 'on your server'}</dd>
        </dl>
      )}
      {!online && ai?.provider === 'cloud' && <p className="text-xs text-warning">You are offline — Online AI is unavailable. {ai.localAvailable ? 'Switch to Local AI in Settings to keep using AI features.' : ''}</p>}
      {ai && ai.provider === 'local' && (
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[13px]">
          <dt className="text-muted-foreground">Model</dt>
          <dd>{ai.active ? `${ai.active.label}${ai.active.tier === 'lightweight' ? ' (lightweight)' : ''}` : '—'}</dd>
          <dt className="text-muted-foreground">Mode</dt>
          <dd>{ai.active ? ACCEL[ai.active.acceleration] : '—'}</dd>
          <dt className="text-muted-foreground">Response time</dt>
          <dd>{ai.latencyMs ? `${(ai.latencyMs / 1000).toFixed(1)} s typical` : '—'}</dd>
          {!compact && (
            <>
              <dt className="text-muted-foreground">Ollama</dt>
              <dd>{ai.ollama.running ? `Running${ai.ollama.version ? ` (v${ai.ollama.version})` : ''}` : ai.ollama.installed ? 'Installed, not running' : 'Not installed'}</dd>
              <dt className="text-muted-foreground">Computer</dt>
              <dd>{gb(ai.hardware.ramMb)} RAM · {ai.hardware.gpu ? `${ai.hardware.gpu}${ai.hardware.vramMb ? ` (${gb(ai.hardware.vramMb)})` : ''}` : 'no dedicated GPU'}</dd>
            </>
          )}
          <dt className="text-muted-foreground">Privacy</dt>
          <dd className="flex items-center gap-1"><Lock className="size-3" /> Nothing leaves this computer</dd>
        </dl>
      )}
      {ai?.provider === 'local' && ai.active?.reason && <p className="text-xs text-muted-foreground">{ai.active.reason}</p>}
      <div className="flex flex-wrap gap-2">
        <Button size="xs" variant="outline" onClick={() => run('check')} loading={busy === 'check'}><RefreshCw /> Check again</Button>
        {ai?.provider === 'local' && !ai.ollama.running && ai.ollama.installed && <Button size="xs" onClick={() => run('start')} loading={busy === 'start'}><Play /> Start Ollama</Button>}
        {aiAvailable(ai) && <Button size="xs" variant="outline" onClick={() => run('test')} loading={busy === 'test'}><Gauge /> Test</Button>}
        <Button size="xs" variant="ghost" asChild><Link to="/settings?tab=ai"><MonitorCog /> AI settings</Link></Button>
      </div>
    </div>
  );
}

/** Header pill: live local-AI status + offline indicator, with details on click. */
export function AIStatusPill() {
  const { ai, online } = useApp();
  const s = statusLabel(ai);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <button className="app-no-drag flex h-8 items-center gap-2 rounded-md border border-transparent px-2.5 text-xs transition-colors hover:border-border hover:bg-[var(--nav-hover)] cursor-default" aria-label={`AI status: ${s.label}`}>
          <StatusDot tone={s.tone} />
          <span className="hidden sm:inline">{s.label}</span>
          {ai?.provider === 'cloud' && <Cloud className="size-3 text-muted-foreground" aria-label="Online" />}
          {ai?.provider === 'local' && ai?.active?.acceleration === 'gpu' && <Zap className="size-3 text-muted-foreground" aria-label="GPU" />}
          {ai?.provider === 'local' && ai?.active?.acceleration === 'cpu' && <Cpu className="size-3 text-muted-foreground" aria-label="CPU" />}
          {!online && <span className="flex items-center gap-1 border-l pl-2 text-info"><WifiOff className="size-3" /> <span className="hidden md:inline">Offline Mode</span></span>}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={8} className="acrylic animate-flyout z-50 w-80 rounded-xl border p-4 text-popover-foreground shadow-[var(--shadow-flyout)]">
          <AIStatusDetails compact />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Dismissable banner shown after the app switches to the lightweight model. */
export function AINoticeBanner() {
  const { ai, setAI } = useApp();
  if (!ai?.notice) return null;
  const dismiss = async () => {
    try {
      const r = await api<{ ai: LocalAIStatus }>('/ai/notice/dismiss', { body: {} });
      setAI(r.ai);
    } catch {
      setAI({ ...ai, notice: null });
    }
  };
  return (
    <div role="status" className="animate-enter mx-4 mt-3 flex items-center gap-3 rounded-lg border border-info/25 bg-info/10 px-4 py-2 text-sm text-info lg:mx-8">
      <Zap className="size-4 shrink-0" />
      <span className="flex-1">{ai.notice}</span>
      <Button size="icon-sm" variant="ghost" onClick={dismiss} aria-label="Dismiss"><X /></Button>
    </div>
  );
}

/** Inline note for AI-powered features when the local AI cannot run. */
export function AIUnavailableNote({ className, feature }: { className?: string; feature?: string }) {
  const { ai } = useApp();
  if (aiAvailable(ai)) return null;
  const title = ai?.state === 'online_not_configured' ? 'Online mode needs an API key' : ai?.state === 'no_model' ? 'No local AI model downloaded' : AI_UNAVAILABLE;
  return (
    <div className={cn('rounded-lg border border-warning/30 bg-warning/8 p-3 text-sm', className)}>
      <div className="font-medium text-warning">{title}</div>
      <div className="mt-0.5 text-muted-foreground">
        {feature ? `${feature} needs the local AI. ` : ''}Scoring, keyword matching and rule-based suggestions keep working. <Link to="/settings?tab=ai" className="font-medium text-primary hover:underline">{ai?.provider === 'cloud' ? 'Open AI settings' : 'Set up local AI'}</Link>
      </div>
    </div>
  );
}
