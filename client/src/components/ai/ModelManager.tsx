import { useState } from 'react';
import { CheckCircle2, CircleDashed, Download, ExternalLink, Play, RefreshCw, Wifi, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import type { LocalAIStatus, PullState } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app';
import { EXTERNAL_LINKS, openExternal } from '@/lib/bridge';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ProgressBar } from '@/components/ui/misc';

/** Approximate download sizes (Q4_K_M) shown before the user starts a download. */
export const MODEL_INFO: Record<string, { size: string; purpose: string }> = {
  'qwen3:4b': { size: '≈2.5 GB', purpose: 'Primary model — best quality. Recommended with a dedicated GPU (5 GB+ video memory).' },
  'qwen2.5:1.5b': { size: '≈1.0 GB', purpose: 'Lightweight model — fast on any computer, including laptops without a GPU.' },
};

export function CheckRow({ ok, pending, children }: { ok: boolean; pending?: boolean; children: React.ReactNode }) {
  const Icon = pending ? CircleDashed : ok ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-start gap-2">
      <Icon className={`mt-0.5 size-4 shrink-0 ${pending ? 'text-muted-foreground' : ok ? 'text-success' : 'text-danger'}`} />
      <span>{children}</span>
    </li>
  );
}

/** Ollama installation status with the official download link (opened in the user's browser — never downloaded silently). */
export function OllamaSetup() {
  const { ai, setAI, refreshAI } = useApp();
  const [busy, setBusy] = useState<'check' | 'start' | null>(null);
  const check = async () => {
    setBusy('check');
    const r = await refreshAI(true);
    setBusy(null);
    if (r?.ollama.running) toast.success(`Ollama is running${r.ollama.version ? ` (v${r.ollama.version})` : ''}.`);
  };
  const start = async () => {
    setBusy('start');
    try {
      const r = await api<{ ok: boolean; ai: LocalAIStatus }>('/ai/start', { body: {} });
      setAI(r.ai);
      if (!r.ok) toast.error('Ollama did not start. Open “Ollama” from the Start menu, then check again.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };
  const running = Boolean(ai?.ollama.running);
  const installed = Boolean(ai?.ollama.installed);
  return (
    <div className="grid gap-3 text-sm">
      <ul className="grid gap-1.5">
        <CheckRow ok={installed} pending={!ai}>Ollama installed</CheckRow>
        <CheckRow ok={running} pending={!ai}>Ollama running{ai?.ollama.version ? ` (v${ai.ollama.version})` : ''}</CheckRow>
      </ul>
      {!installed && (
        <div className="grid gap-2 rounded-lg border bg-subtle p-3">
          <p>ResumeForge uses <span className="font-medium">Ollama</span>, a free app that runs AI models on your own computer. Install it once from the official website:</p>
          <ol className="grid list-decimal gap-1 pl-5 text-muted-foreground">
            <li>Click <span className="font-medium text-foreground">Get Ollama</span> — the official download page opens in your browser.</li>
            <li>Run the installer (OllamaSetup.exe) and finish the setup.</li>
            <li>Come back here and click <span className="font-medium text-foreground">Check again</span>.</li>
          </ol>
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Wifi className="size-3.5" /> Internet is needed only for setup. ResumeForge never downloads or runs installers itself.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => void openExternal(EXTERNAL_LINKS.ollamaWindows)}><ExternalLink /> Get Ollama</Button>
            <Button size="sm" variant="outline" onClick={check} loading={busy === 'check'}><RefreshCw /> Check again</Button>
          </div>
        </div>
      )}
      {installed && !running && (
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" onClick={start} loading={busy === 'start'}><Play /> Start Ollama</Button>
          <Button size="sm" variant="outline" onClick={check} loading={busy === 'check'}><RefreshCw /> Check again</Button>
        </div>
      )}
    </div>
  );
}

function PullProgress({ pull }: { pull: PullState }) {
  const mb = (b: number) => `${(b / 1024 / 1024).toFixed(0)} MB`;
  return (
    <div className="grid gap-1">
      <ProgressBar value={pull.percent} tone="primary" label={`Downloading ${pull.model}`} />
      <div className="flex justify-between text-xs text-muted-foreground">
        <span className="capitalize">{pull.message}</span>
        <span>{pull.total ? `${mb(pull.completed)} / ${mb(pull.total)} · ${pull.percent}%` : ''}</span>
      </div>
    </div>
  );
}

/** Primary + lightweight model with download buttons and live progress. */
export function ModelList({ recommended }: { recommended?: string | null }) {
  const { ai, setAI, online } = useApp();
  const [starting, setStarting] = useState<string | null>(null);
  const pull = ai?.pull;
  const active = pull && (pull.status === 'downloading' || pull.status === 'verifying');

  const download = async (model: string) => {
    setStarting(model);
    try {
      await api('/ai/pull', { body: { model } });
      const r = await api<{ ai: LocalAIStatus }>('/ai/status');
      setAI(r.ai);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setStarting(null);
    }
  };
  const cancel = async () => {
    try {
      await api('/ai/pull/cancel', { body: {} });
      const r = await api<{ ai: LocalAIStatus }>('/ai/status');
      setAI(r.ai);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };

  if (!ai) return null;
  return (
    <div className="grid gap-3">
      {ai.models.map((m) => {
        const info = MODEL_INFO[m.name];
        const mine = pull?.model === m.name;
        return (
          <div key={m.role} className="grid gap-2 rounded-lg border p-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 font-medium">
                  {m.label}
                  <Badge variant="muted">{m.role === 'primary' ? 'Primary' : 'Lightweight'}</Badge>
                  {recommended === m.name && <Badge variant="primary">Recommended for this computer</Badge>}
                  {ai.active?.model === m.name && <Badge variant="success">In use</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">{info?.purpose ?? m.name}</div>
              </div>
              {m.installed ? (
                <Badge variant="success"><CheckCircle2 /> Downloaded{m.sizeMb ? ` · ${(m.sizeMb / 1024).toFixed(1)} GB` : ''}</Badge>
              ) : mine && active ? (
                <Button size="xs" variant="outline" onClick={cancel}>Cancel</Button>
              ) : (
                <Button size="xs" onClick={() => download(m.name)} loading={starting === m.name} disabled={!ai.ollama.running || Boolean(active) || !online}>
                  <Download /> Download {info?.size ?? ''}
                </Button>
              )}
            </div>
            {mine && pull && active && <PullProgress pull={pull} />}
            {mine && pull?.status === 'error' && <p className="text-xs text-danger">{pull.error}</p>}
            {mine && pull?.status === 'done' && !m.installed && <p className="text-xs text-success">Download complete.</p>}
          </div>
        );
      })}
      {!ai.ollama.running && <p className="text-xs text-muted-foreground">Start Ollama to download models.</p>}
      {!online && <p className="text-xs text-muted-foreground">You are offline. Connect to the internet once to download a model — after that everything works offline.</p>}
    </div>
  );
}

/** The model this computer should use, from the detected hardware. */
export function recommendedModel(ai: LocalAIStatus | null): string | null {
  if (!ai) return null;
  const vram = ai.hardware.vramMb ?? 0;
  return vram >= 5000 && !ai.hardware.integratedOnly ? ai.settings.primaryModel : ai.settings.fallbackModel;
}
