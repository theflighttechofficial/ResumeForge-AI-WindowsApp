import { useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, ChevronDown, Cloud, ExternalLink, FileText, KeyRound, Laptop, RefreshCw, ScanSearch, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { CLOUD_PROVIDERS, CLOUD_PROVIDER_IDS, type AISettings, type CloudConnection, type CloudProviderId, type LocalAIStatus, type VerifyKeyResult } from '@resumeforge/shared';
import { api, errorMessage } from '@/lib/api';
import { useApp } from '@/lib/app';
import { openExternal } from '@/lib/bridge';
import { cn, timeAgo } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field, Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Switch } from '@/components/ui/misc';

/** What Online mode sends, in one sentence, shown wherever it can be turned on. */
export const ONLINE_DISCLOSURE =
  'In Online mode, the resume and job text needed for each AI request is sent to the AI provider whose API key you add (and, for providers that read PDFs, a hard-to-read PDF itself). Email addresses, phone numbers and profile links are replaced with placeholders first. That provider’s API terms apply. Everything else — storage, scoring, matching, exports — stays on this computer.';

async function saveSettings(patch: Partial<AISettings>): Promise<LocalAIStatus> {
  return (await api<{ ai: LocalAIStatus }>('/ai/settings', { method: 'PUT', body: patch })).ai;
}

/** Neutral monogram tile for a provider (no third-party logos). */
const TINTS = ['#2563eb', '#7c3aed', '#0891b2', '#16a34a', '#ea580c', '#db2777', '#4f46e5', '#0d9488', '#ca8a04', '#9333ea', '#0284c7', '#e11d48', '#65a30d', '#57534e'];
export function ProviderMark({ id, className }: { id: CloudProviderId; className?: string }) {
  const label = CLOUD_PROVIDERS[id]?.label ?? id;
  const initials = id === 'custom' ? '</>' : label.replace(/^(Google|Anthropic|xAI|Mistral) /, '').split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  const tint = TINTS[CLOUD_PROVIDER_IDS.indexOf(id) % TINTS.length];
  return (
    <span aria-hidden className={cn('inline-flex size-9 shrink-0 items-center justify-center rounded-lg text-[12px] font-bold text-white shadow-[inset_0_-1px_0_rgba(0,0,0,0.25)]', className)} style={{ background: `linear-gradient(135deg, ${tint}, color-mix(in oklab, ${tint} 70%, black))` }}>
      {initials}
    </span>
  );
}

/**
 * Paste any provider's API key. The app works out which provider it belongs to,
 * verifies it with that provider, lists the models it can use, and stores it encrypted.
 */
export function ApiKeySetup({ onSaved }: { onSaved?: (c: CloudConnection) => void }) {
  const { setAI } = useApp();
  const [key, setKey] = useState('');
  const [advanced, setAdvanced] = useState(false);
  const [provider, setProvider] = useState<'' | CloudProviderId>('');
  const [baseUrl, setBaseUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VerifyKeyResult | null>(null);

  const verify = async () => {
    setBusy(true);
    setResult(null);
    try {
      const custom = provider === 'custom';
      const r = await api<VerifyKeyResult>('/ai/keys', { body: { apiKey: key.trim(), ...(provider && !custom ? { provider } : {}), ...(custom ? { baseUrl: baseUrl.trim() } : {}) } });
      setResult(r);
      if (r.ok) {
        setAI(r.ai);
        setKey('');
        toast.success(`${r.connection.label} key verified and saved`, { description: `${r.detectedBy === 'prefix' ? 'Recognised from the key format' : r.detectedBy === 'probe' ? 'Identified by asking the provider' : 'Provider you chose'} · using ${r.connection.defaultModel}` });
        onSaved?.(r.connection);
      }
    } catch (e) {
      setResult({ ok: false, error: errorMessage(e), tried: [] });
    } finally {
      setBusy(false);
    }
  };

  const guess = guessProvider(key);
  const keyUrlProvider = provider && provider !== 'custom' ? provider : guess;
  return (
    <div className="grid gap-3">
      <Field label="API key" hint={<>Paste a key from OpenAI, Anthropic Claude, Google Gemini, Groq, Mistral, OpenRouter, DeepSeek, xAI, Together, Perplexity, Cohere, Fireworks or Cerebras. The app recognises it automatically.</>}>
        <div className="relative">
          <Input type="password" autoComplete="off" spellCheck={false} value={key} onChange={(e) => { setKey(e.target.value); setResult(null); }} onKeyDown={(e) => { if (e.key === 'Enter' && key.trim().length >= 10) void verify(); }} placeholder="sk-…, sk-ant-…, AIza…, gsk_…" aria-label="API key" className="pr-32 font-mono text-[13px]" />
          <AnimatePresence>
            {guess && !provider && (
              <motion.span initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded-md bg-accent px-1.5 py-0.5 text-[11px] font-semibold text-accent-foreground">
                Looks like {CLOUD_PROVIDERS[guess].label}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      </Field>

      <button type="button" className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => setAdvanced((a) => !a)} aria-expanded={advanced}>
        <ChevronDown className={cn('size-3.5 transition-transform', advanced && 'rotate-180')} /> Choose the provider yourself or use your own server
      </button>
      <AnimatePresence initial={false}>
        {advanced && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: [0.1, 0.9, 0.2, 1] }} className="overflow-hidden">
            <div className="grid gap-3 rounded-lg border bg-card/60 p-3 sm:grid-cols-2">
              <Field label="Provider">
                <Select value={provider} onValueChange={(v) => setProvider(v as '' | CloudProviderId)} ariaLabel="Provider"
                  options={[{ value: '', label: 'Detect automatically' }, ...CLOUD_PROVIDER_IDS.map((id) => ({ value: id, label: CLOUD_PROVIDERS[id].label, hint: CLOUD_PROVIDERS[id].keyHint }))]} />
              </Field>
              {provider === 'custom' && (
                <Field label="Server address" hint="Any OpenAI-compatible API, e.g. LM Studio (http://localhost:1234/v1) or your company gateway (https only).">
                  <Input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder="https://my-server.example.com/v1" aria-label="Server address" />
                </Field>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div className="flex flex-wrap items-center gap-2">
        <Button onClick={verify} loading={busy} disabled={key.trim().length < 10 || (provider === 'custom' && !baseUrl.trim())}><ScanSearch /> Verify &amp; save key</Button>
        {keyUrlProvider && CLOUD_PROVIDERS[keyUrlProvider].keyUrl && (
          <Button variant="ghost" size="sm" onClick={() => void openExternal(CLOUD_PROVIDERS[keyUrlProvider].keyUrl!)}>Get an API key from {CLOUD_PROVIDERS[keyUrlProvider].label} <ExternalLink /></Button>
        )}
      </div>

      <AnimatePresence mode="wait">
        {result && (
          <motion.div key={result.ok ? 'ok' : 'err'} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: [0.1, 0.9, 0.2, 1] }}>
            {result.ok ? (
              <div className="flex items-center gap-3 rounded-lg border border-success/30 bg-success/8 p-3" role="status">
                <ProviderMark id={result.connection.provider} />
                <div className="min-w-0 flex-1 text-sm">
                  <div className="flex items-center gap-1.5 font-semibold"><CheckCircle2 className="size-4 text-success" /> {result.connection.label} key verified</div>
                  <div className="text-xs text-muted-foreground">
                    {result.detectedBy === 'prefix' ? 'Recognised from the key format' : result.detectedBy === 'probe' ? 'Identified by asking the provider' : 'Provider you chose'}
                    {' · '}{result.connection.models.length ? `${result.connection.models.length} models available · using ${result.connection.defaultModel}` : `using ${result.connection.defaultModel}`}
                  </div>
                  {result.connection.note && <div className="mt-1 text-xs text-warning">{result.connection.note}</div>}
                </div>
              </div>
            ) : (
              <div className="rounded-lg border border-danger/30 bg-danger/8 p-3 text-sm" role="alert">
                <div className="font-semibold text-danger">Key not verified</div>
                <div className="text-muted-foreground">{result.error}</div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** Client-side hint only (the server decides): what the pasted key looks like. */
function guessProvider(k: string): CloudProviderId | null {
  const key = k.trim();
  if (key.length < 6) return null;
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('gsk_')) return 'groq';
  if (key.startsWith('xai-')) return 'xai';
  if (key.startsWith('pplx-')) return 'perplexity';
  if (key.startsWith('csk-')) return 'cerebras';
  if (key.startsWith('fw_')) return 'fireworks';
  if (key.startsWith('AIza') || key.startsWith('AQ.')) return 'gemini';
  if (key.startsWith('sk-proj-') || key.includes('T3BlbkFJ')) return 'openai';
  if (/^sk-[a-z0-9]{32}$/.test(key)) return 'deepseek';
  return null;
}

/** Saved keys: pick which one Online mode uses, choose its model, re-test or remove. */
export function ConnectionsList() {
  const { ai, setAI } = useApp();
  const [busy, setBusy] = useState<string | null>(null);
  if (!ai) return null;
  const conns = ai.online.connections;
  if (!conns.length) return null;
  const active = ai.online.provider;

  const act = async (id: CloudProviderId, kind: 'use' | 'test' | 'remove') => {
    setBusy(`${kind}:${id}`);
    try {
      if (kind === 'use') {
        setAI(await saveSettings({ cloudProvider: id }));
        toast.success(`Online mode now uses ${CLOUD_PROVIDERS[id].label}.`);
      } else if (kind === 'test') {
        const r = await api<VerifyKeyResult>(`/ai/keys/${id}/test`, { body: {} });
        if (r.ok) { setAI(r.ai); toast.success(`${r.connection.label}: key works (${r.connection.models.length || 'default'} models).`); }
        else toast.error(r.error);
      } else {
        const r = await api<{ ai: LocalAIStatus }>(`/ai/keys/${id}`, { method: 'DELETE' });
        setAI(r.ai);
        toast.success(`${CLOUD_PROVIDERS[id].label} key removed from this account.`);
      }
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="grid gap-2" role="list" aria-label="Saved API keys">
      {conns.map((c) => {
        const isActive = c.provider === active;
        return (
          <div key={c.provider} role="listitem" className={cn('grid gap-3 rounded-lg border bg-card p-3 transition-colors', isActive && 'border-primary/50 bg-accent/40')}>
            <div className="flex flex-wrap items-center gap-3">
              <ProviderMark id={c.provider} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold">
                  {c.label}
                  {isActive && <Badge variant="primary"><Sparkles /> In use</Badge>}
                  {c.pdf && <Badge variant="muted"><FileText /> Reads PDFs</Badge>}
                </div>
                <div className="text-xs text-muted-foreground">
                  Key {c.keyHint} · {c.keySource === 'environment' ? 'from the server configuration' : ai.online.encryption === 'os' ? 'encrypted with Windows credential protection' : 'stored encrypted'} · verified {timeAgo(c.verifiedAt)}
                </div>
                {c.note && <div className="text-xs text-warning">{c.note}</div>}
              </div>
              <div className="flex gap-1.5">
                {!isActive && <Button size="xs" variant="outline" onClick={() => act(c.provider, 'use')} loading={busy === `use:${c.provider}`}>Use</Button>}
                <Button size="xs" variant="ghost" onClick={() => act(c.provider, 'test')} loading={busy === `test:${c.provider}`} aria-label={`Test ${c.label} key`}><RefreshCw /> Test</Button>
                {c.keySource === 'settings' && <Button size="xs" variant="ghost" onClick={() => act(c.provider, 'remove')} loading={busy === `remove:${c.provider}`} aria-label={`Remove ${c.label} key`}><Trash2 /></Button>}
              </div>
            </div>
            {isActive && <ModelPicker connection={c} />}
          </div>
        );
      })}
      {ai.online.lastError && <p className="text-xs text-danger" role="alert">{ai.online.lastError}</p>}
    </div>
  );
}

function ModelPicker({ connection }: { connection: CloudConnection }) {
  const { ai, setAI } = useApp();
  if (!ai) return null;
  const current = ai.online.model;
  const models = [...new Set([current, connection.defaultModel, ...connection.models].filter(Boolean))];
  const setModel = async (m: string) => {
    try {
      setAI(await saveSettings({ cloudModel: m === connection.defaultModel ? '' : m }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  return (
    <Field label="Model" hint="The recommended model is fast and low-cost for resume work. Larger models write richer rewrites but cost more.">
      <Select value={current} onValueChange={setModel} ariaLabel="Model"
        options={models.slice(0, 300).map((m) => ({ value: m, label: m, hint: m === connection.defaultModel ? 'Recommended' : undefined }))} />
    </Field>
  );
}

/** Local (Ollama) vs Online (the user's own API key) with explicit consent. */
export function ProviderChoice() {
  const { ai, setAI } = useApp();
  const qc = useQueryClient();
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  useEffect(() => { if (ai?.settings.onlineConsent) setConsent(true); }, [ai?.settings.onlineConsent]);
  if (!ai) return null;
  const choose = async (provider: 'local' | 'cloud') => {
    if (provider === ai.provider) return;
    if (provider === 'cloud' && !consent && ai.localAvailable) {
      toast.error('Please confirm the Online mode notice first.');
      return;
    }
    setBusy(true);
    try {
      setAI(await saveSettings({ provider, onlineConsent: provider === 'cloud' ? true : ai.settings.onlineConsent }));
      void qc.invalidateQueries({ queryKey: ['privacy'] });
      toast.success(provider === 'cloud' ? 'Online mode on — your AI provider will handle AI requests.' : 'Local AI on — nothing is sent anywhere.');
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const togglePdf = async (v: boolean) => {
    try {
      setAI(await saveSettings({ cloudPdfFallback: v }));
    } catch (e) {
      toast.error(errorMessage(e));
    }
  };
  const options = [
    ...(ai.localAvailable ? [{ id: 'local' as const, icon: Laptop, title: 'Local AI (Ollama)', text: 'Private and offline. Runs on this computer.' }] : []),
    { id: 'cloud' as const, icon: Cloud, title: 'Online mode', text: 'Your own API key from any AI provider. Fast on any computer; needs internet.' },
  ];
  const cloud = ai.provider === 'cloud' || !ai.localAvailable;
  const hasKeys = ai.online.connections.length > 0;
  return (
    <div className="grid gap-4">
      <div className={cn('grid gap-2', options.length > 1 && 'sm:grid-cols-2')} role="radiogroup" aria-label="AI provider">
        {options.map((o) => {
          const selected = ai.provider === o.id;
          return (
            <button key={o.id} type="button" role="radio" aria-checked={selected} disabled={busy} onClick={() => void choose(o.id)}
              className={cn('group relative flex items-start gap-3 overflow-hidden rounded-xl border bg-card p-4 text-left cursor-default transition-all duration-200 hover:bg-[var(--control-hover)]', selected && 'border-primary/60 bg-accent/50 hover:bg-accent/60')}>
              <span className={cn('flex size-9 items-center justify-center rounded-lg bg-muted transition-colors', selected && 'bg-primary text-primary-foreground')}><o.icon className="size-[18px]" /></span>
              <span className="grid gap-0.5">
                <span className="flex items-center gap-2 font-semibold">{o.title}{selected && <CheckCircle2 className="size-4 text-primary" />}</span>
                <span className="text-xs text-muted-foreground">{o.text}</span>
              </span>
            </button>
          );
        })}
      </div>
      {ai.localAvailable && (
        <label className="flex items-start gap-2.5 rounded-lg border border-warning/30 bg-warning/6 p-3 text-xs leading-relaxed">
          <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-primary)]" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-label="I understand what Online mode sends to the AI provider" />
          <span><ShieldAlert className="mr-1 inline size-3.5 text-warning" />{ONLINE_DISCLOSURE}</span>
        </label>
      )}
      {cloud && (
        <div className="grid gap-3">
          <ConnectionsList />
          {(!hasKeys || adding) ? (
            <div className="rounded-xl border bg-card p-4"><ApiKeySetup onSaved={() => setAdding(false)} /></div>
          ) : (
            <div><Button variant="outline" size="sm" onClick={() => setAdding(true)}><KeyRound /> Add another API key</Button></div>
          )}
          {hasKeys && (
            <label className="flex items-start justify-between gap-4 rounded-lg border bg-card p-3 text-sm">
              <span>
                <span className="font-semibold">Let the online AI re-read hard PDFs</span>
                <span className="block text-xs text-muted-foreground">
                  When a two-column or unusual PDF comes out jumbled, {ai.online.pdfCapable ? `${ai.online.providerLabel} reads the original file` : 'a provider that reads PDFs (OpenAI, Claude or Gemini) reads the original file'}. Every value is still checked against your file.
                </span>
              </span>
              <Switch checked={ai.settings.cloudPdfFallback} onCheckedChange={togglePdf} aria-label="Let the online AI re-read hard PDFs" />
            </label>
          )}
        </div>
      )}
    </div>
  );
}
