import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { CLOUD_PROVIDERS, DEFAULT_AI_SETTINGS, modelLabel, providerLabel, type AISettings, type CloudConnection, type CloudProviderId, type LocalAIStatus, type PullState, type VerifyKeyResult } from '@resumeforge/shared';
import { env } from '../config/env';
import { AIError, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';
import type { Repository } from '../repositories/types';
import { defaultRunner, detectHardware, type CommandRunner, type HardwareInfo } from './hardware';
import { findOllamaExecutable, OllamaClient, startOllama } from './ollama';
import { createCloudClient, type ClientVariant, type CloudClient } from './providers/clients';
import { providerSpec } from './providers/registry';
import { verifyApiKey } from './providers/verify';
import { secretCipher } from '../core/secrets';
import { dataPaths } from '../config/env';
import { runTask } from './runTask';
import { redactContactDetails } from './redact';
import type { AITask } from './types';

// ---------------------------------------------------------------------------
// Model selection (pure, unit-tested across hardware profiles)
// ---------------------------------------------------------------------------

/** Qwen3 4B in Q4_K_M needs ~2.6 GB of weights + KV cache + runtime overhead to stay fully on the GPU. */
export const PRIMARY_MIN_VRAM_MB = 5000;
/** Below this much total RAM the context window is reduced. */
export const LOW_RAM_MB = 8000;
/** Successful primary requests slower than this (median) switch to Lightweight mode. */
export const SLOW_PRIMARY_MS = 60_000;
/** After a primary-model failure, stay in Lightweight mode for this long. */
export const PRIMARY_COOLDOWN_MS = 10 * 60_000;

export interface ModelChoice {
  model: string | null;
  tier: 'primary' | 'lightweight' | 'none';
  reason: string;
  numCtx: number;
  acceleration: 'gpu' | 'cpu' | 'unknown';
}

export function chooseModel(i: { hw: HardwareInfo; installed: Set<string>; settings: AISettings; primaryFailedAt: number | null; primarySlow: boolean; now?: number }): ModelChoice {
  const { hw, settings } = i;
  const has = (m: string) => i.installed.has(normaliseTag(m));
  const primaryOk = has(settings.primaryModel);
  const fallbackOk = has(settings.fallbackModel);
  const lowMemory = hw.ram.totalMb < LOW_RAM_MB || hw.ram.freeMb < 2500;
  const numCtx = lowMemory ? 4096 : 8192;
  const gpu = hw.bestGpu;
  const gpuFitsPrimary = Boolean(gpu && (gpu.vramMb ?? 0) >= PRIMARY_MIN_VRAM_MB);
  const cpuCanRunPrimary = settings.allowPrimaryOnCpu && hw.ram.totalMb >= 16_000 && hw.cpu.threads >= 8 && hw.ram.freeMb >= 6000;
  const now = i.now ?? Date.now();
  const recentlyFailed = i.primaryFailedAt !== null && now - i.primaryFailedAt < PRIMARY_COOLDOWN_MS;
  const light = (reason: string): ModelChoice => ({ model: settings.fallbackModel, tier: 'lightweight', reason, numCtx, acceleration: gpu && (gpu.vramMb ?? 0) >= 2500 ? 'gpu' : 'cpu' });
  const primary = (reason: string, acceleration: ModelChoice['acceleration']): ModelChoice => ({ model: settings.primaryModel, tier: 'primary', reason, numCtx, acceleration });

  if (!primaryOk && !fallbackOk) return { model: null, tier: 'none', reason: 'No AI model is downloaded yet.', numCtx, acceleration: 'unknown' };
  if (!primaryOk) return light(`${modelLabel(settings.primaryModel)} is not downloaded, so the lightweight model is used.`);
  if (!fallbackOk) {
    // only the primary is available — use it, but say when it will be slow
    return gpuFitsPrimary ? primary('GPU acceleration active.', 'gpu') : primary('Running on the CPU. Download the lightweight model for faster responses on this computer.', 'cpu');
  }
  if (settings.lightweightMode) return light('Lightweight mode is turned on in Settings.');
  if (recentlyFailed) return light('Switched to Lightweight AI mode because your system could not efficiently run the primary model.');
  if (i.primarySlow) return light('Switched to Lightweight AI mode because responses from the primary model were too slow on this computer.');
  if (gpuFitsPrimary) return primary('GPU acceleration active.', 'gpu');
  if (cpuCanRunPrimary) return primary('Running on the CPU (allowed in Settings). Responses may take longer.', 'cpu');
  if (gpu && (gpu.vramMb ?? 0) > 0) return light(`Limited GPU memory (${Math.round((gpu.vramMb ?? 0) / 1024 * 10) / 10} GB) — the lightweight model keeps responses fast.`);
  if (lowMemory) return light('Limited available memory — the lightweight model keeps the app responsive.');
  return light('No dedicated GPU detected — the lightweight model keeps responses fast on the CPU.');
}

export function normaliseTag(m: string): string {
  const t = m.trim().toLowerCase();
  return t.includes(':') ? t : `${t}:latest`;
}

const LENGTH_SCALE: Record<AISettings['responseLength'], number> = { concise: 0.7, standard: 1, detailed: 1.4 };

// ---------------------------------------------------------------------------
// AIService — every AI feature goes through generate()
// ---------------------------------------------------------------------------

interface Snapshot {
  checkedAt: number;
  ollama: { installed: boolean; executable: string | null; running: boolean; version: string | null };
  installed: Map<string, number>;
  hw: HardwareInfo;
  choice: ModelChoice;
}

export interface GenerateResult<O> {
  output: O;
  model: string;
  tier: 'primary' | 'lightweight';
  cached: boolean;
  ms: number;
  /** set when this request had to switch to the lightweight model */
  notice: string | null;
  /** who answered: the local model or an online provider */
  via: 'local' | CloudProviderId;
}

interface StoredConnection {
  baseUrl: string | null;
  models: string[];
  defaultModel: string;
  verifiedAt: string | null;
  note: string | null;
  variant?: ClientVariant;
}

const CONNECTIONS_KEY = 'cloud:connections';
const secretKey = (p: CloudProviderId) => `secret:cloud:${p}`;

export class AIService {
  private snap: Snapshot | null = null;
  private refreshing: Promise<Snapshot> | null = null;
  private primaryFailedAt: number | null = null;
  private notice: string | null = null;
  private pullState: PullState | null = null;
  private pullAbort: AbortController | null = null;
  private gpuActive: boolean | null = null;
  private onlineError: string | null = null;
  private onlineLatency: number[] = [];

  constructor(
    private readonly repo: () => Repository,
    readonly client: OllamaClient,
    private readonly run: CommandRunner = defaultRunner,
  ) {}

  /** null while nobody is signed in (local accounts): AI settings then show defaults. */
  private tryRepo(): Repository | null {
    try {
      return this.repo();
    } catch {
      return null;
    }
  }

  /** Forget per-account state when a different account signs in. */
  resetForAccount() {
    this.primaryFailedAt = null;
    this.notice = null;
    this.onlineError = null;
    this.onlineLatency = [];
    this.snap = null;
  }

  /** Ollama is only used by the desktop app (the web edition has no local AI). */
  localAvailable(): boolean {
    return env().edition !== 'web';
  }

  settings(): AISettings {
    const repo = this.tryRepo();
    const raw = { ...(repo?.getSetting<Record<string, unknown>>('ai', {}) ?? {}) };
    // settings saved before multi-provider Online mode
    if (raw.provider === 'gemini') { raw.provider = 'cloud'; raw.cloudProvider = 'gemini'; }
    if (typeof raw.geminiModel === 'string' && raw.cloudModel === undefined && raw.cloudProvider === 'gemini') raw.cloudModel = raw.geminiModel;
    if (typeof raw.geminiPdfFallback === 'boolean' && raw.cloudPdfFallback === undefined) raw.cloudPdfFallback = raw.geminiPdfFallback;
    delete raw.geminiModel;
    delete raw.geminiPdfFallback;
    const s = { ...DEFAULT_AI_SETTINGS, ...(raw as Partial<AISettings>) };
    if (!this.localAvailable()) s.provider = 'cloud';
    if (s.cloudProvider && !CLOUD_PROVIDERS[s.cloudProvider]) s.cloudProvider = null;
    return s;
  }

  // ---- Online mode — only with the user's own key and explicit choice ------------------------------
  private cipher() {
    return secretCipher(path.join(dataPaths().root, 'data', '.secret-key'));
  }

  private stored(): Record<string, StoredConnection> {
    const repo = this.tryRepo();
    if (!repo) return {};
    const conns = { ...repo.getSetting<Record<string, StoredConnection>>(CONNECTIONS_KEY, {}) };
    // a Gemini key saved by an earlier version
    const legacy = repo.getSetting<string | null>('secret:gemini', null);
    if (legacy) {
      if (!repo.getSetting<string | null>(secretKey('gemini'), null)) repo.setSetting(secretKey('gemini'), legacy);
      conns.gemini = conns.gemini ?? { baseUrl: null, models: [], defaultModel: '', verifiedAt: null, note: null };
      repo.setSetting(CONNECTIONS_KEY, conns);
      repo.setSetting('secret:gemini', null);
    }
    return conns;
  }

  /** Decrypted key for a provider (environment key first for Gemini on a server). */
  keyFor(provider: CloudProviderId): string | null {
    if (provider === 'gemini' && env().geminiApiKey) return env().geminiApiKey;
    this.stored();
    const enc = this.tryRepo()?.getSetting<string | null>(secretKey(provider), null);
    if (!enc) return null;
    try {
      return this.cipher().decrypt(enc);
    } catch {
      logger.warn('stored api key could not be decrypted', { provider });
      return null;
    }
  }

  private keySourceFor(provider: CloudProviderId): 'settings' | 'environment' | null {
    if (provider === 'gemini' && env().geminiApiKey) return 'environment';
    return this.tryRepo()?.getSetting<string | null>(secretKey(provider), null) ? 'settings' : null;
  }

  connections(): CloudConnection[] {
    const stored = this.stored();
    const ids = new Set<CloudProviderId>(Object.keys(stored) as CloudProviderId[]);
    if (env().geminiApiKey) ids.add('gemini');
    const out: CloudConnection[] = [];
    for (const id of ids) {
      const source = this.keySourceFor(id);
      if (!CLOUD_PROVIDERS[id] || !source) continue;
      const key = this.keyFor(id);
      const c = stored[id] ?? { baseUrl: null, models: [], defaultModel: '', verifiedAt: null, note: null };
      out.push({
        provider: id,
        label: id === 'custom' && c.baseUrl ? `${CLOUD_PROVIDERS.custom.label} (${new URL(c.baseUrl).host})` : CLOUD_PROVIDERS[id].label,
        keyHint: key ? `…${key.slice(-4)}` : '…',
        keySource: source,
        baseUrl: c.baseUrl,
        models: c.models,
        defaultModel: c.defaultModel || providerSpec(id, c.baseUrl).fallbackModel,
        verifiedAt: c.verifiedAt,
        note: c.note,
        pdf: CLOUD_PROVIDERS[id].pdf && c.variant !== 'openai-compat',
      });
    }
    const order = Object.keys(CLOUD_PROVIDERS);
    return out.sort((a, b) => order.indexOf(a.provider) - order.indexOf(b.provider));
  }

  /** The provider and model Online mode uses right now (null when no key is saved). */
  activeCloud(): { provider: CloudProviderId; model: string; connection: CloudConnection } | null {
    const settings = this.settings();
    const conns = this.connections();
    const conn = conns.find((c) => c.provider === settings.cloudProvider) ?? conns[0];
    if (!conn) return null;
    const model = conn.provider === settings.cloudProvider && settings.cloudModel ? settings.cloudModel : conn.defaultModel;
    return { provider: conn.provider, model, connection: conn };
  }

  cloudClient(provider: CloudProviderId): CloudClient {
    const key = this.keyFor(provider);
    if (!key) throw new AIError('online_not_configured', 'Online mode needs an API key. Add one in Settings → AI.');
    const c = this.stored()[provider];
    return createCloudClient(provider, key, { baseUrl: c?.baseUrl ?? null, variant: c?.variant });
  }

  /** Online mode is selected and has a key. */
  onlineActive(): boolean {
    return this.settings().provider === 'cloud' && this.activeCloud() !== null;
  }

  /** The active online provider can read PDF files directly. */
  onlinePdfCapable(): boolean {
    return Boolean(this.activeCloud()?.connection.pdf);
  }

  /**
   * Detects which provider a pasted key belongs to, verifies it, and saves it
   * (encrypted). The first saved key becomes the Online-mode provider.
   */
  async addApiKey(input: { apiKey: string; baseUrl?: string; provider?: CloudProviderId }): Promise<VerifyKeyResult> {
    let outcome;
    try {
      outcome = await verifyApiKey(input.apiKey, { provider: input.provider, baseUrl: input.baseUrl ?? null });
    } catch (err) {
      if (err instanceof AIError) return { ok: false, error: err.message, tried: [] };
      throw err;
    }
    if (!outcome.ok) return { ok: false, error: outcome.error, tried: outcome.tried.map((t) => CLOUD_PROVIDERS[t].label) };
    const v = outcome.key;
    const repo = this.repo();
    const conns = this.stored();
    conns[v.provider] = { baseUrl: v.provider === 'custom' ? (input.baseUrl ?? null)?.replace(/\/+$/, '') ?? null : null, models: v.models.slice(0, 400), defaultModel: v.defaultModel, verifiedAt: new Date().toISOString(), note: v.note, variant: v.variant };
    repo.setSetting(CONNECTIONS_KEY, conns);
    repo.setSetting(secretKey(v.provider), this.cipher().encrypt(input.apiKey.trim()));
    const settings = this.settings();
    if (!settings.cloudProvider || !this.keyFor(settings.cloudProvider) || settings.cloudProvider === v.provider) {
      this.updateSettings({ cloudProvider: v.provider, cloudModel: settings.cloudProvider === v.provider && settings.cloudModel && (v.models.length === 0 || v.models.includes(settings.cloudModel)) ? settings.cloudModel : '' });
    }
    this.onlineError = null;
    logger.info('api key verified and saved', { provider: v.provider, detectedBy: v.detectedBy, models: v.models.length });
    const connection = this.connections().find((c) => c.provider === v.provider)!;
    return { ok: true, connection, detectedBy: v.detectedBy, ai: this.status() };
  }

  removeApiKey(provider: CloudProviderId) {
    const repo = this.repo();
    const conns = this.stored();
    delete conns[provider];
    repo.setSetting(CONNECTIONS_KEY, conns);
    repo.setSetting(secretKey(provider), null);
    if (provider === 'gemini') repo.setSetting('secret:gemini', null);
    const s = this.settings();
    if (s.cloudProvider === provider) {
      const next = this.connections()[0]?.provider ?? null;
      this.updateSettings({ cloudProvider: next, cloudModel: '' });
    }
    this.onlineError = null;
  }

  /** Re-checks a saved key and refreshes its model list. */
  async retestApiKey(provider: CloudProviderId): Promise<VerifyKeyResult> {
    const key = this.keyFor(provider);
    if (!key) return { ok: false, error: 'No key is saved for this provider.', tried: [] };
    const conn = this.stored()[provider];
    const r = await this.addApiKey({ apiKey: key, provider, baseUrl: conn?.baseUrl ?? undefined });
    if (!r.ok) this.onlineError = r.error;
    return r;
  }

  updateSettings(patch: Partial<AISettings>): AISettings {
    const before = this.settings();
    const next = { ...before, ...patch };
    // a model name belongs to one provider: switching provider resets it unless one is given
    if (patch.cloudProvider !== undefined && patch.cloudProvider !== before.cloudProvider && patch.cloudModel === undefined) next.cloudModel = '';
    if (!this.localAvailable()) next.provider = 'cloud';
    this.repo().setSetting('ai', next);
    this.onlineError = null;
    if (patch.primaryModel || patch.fallbackModel || patch.lightweightMode === false) this.primaryFailedAt = null;
    this.snap = null;
    return next;
  }

  private primarySlow(model: string): boolean {
    const repo = this.tryRepo();
    if (!repo) return false;
    const ok = repo.recentAIMetrics(model, 8).filter((m) => m.ok).map((m) => m.ms).sort((a, b) => a - b);
    if (ok.length < 3) return false;
    return ok[Math.floor(ok.length / 2)] > SLOW_PRIMARY_MS;
  }

  /** Re-checks Ollama, installed models and hardware (cached for 15 s unless forced). */
  async refresh(force = false): Promise<Snapshot> {
    if (!force && this.snap && Date.now() - this.snap.checkedAt < 15_000) return this.snap;
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      const settings = this.settings();
      let version: string | null = null;
      const local = this.localAvailable();
      if (local) { try { version = await this.client.version(); } catch { version = null; } }
      const executable = !local || version ? (this.snap?.ollama.executable ?? null) : await findOllamaExecutable(this.run);
      const installed = new Map<string, number>();
      if (version) {
        try { for (const m of await this.client.tags()) installed.set(normaliseTag(m.name), m.size); } catch { /* treat as none */ }
      }
      const hw = await detectHardware(this.run, { fresh: force });
      const choice = chooseModel({ hw, installed: new Set(installed.keys()), settings, primaryFailedAt: this.primaryFailedAt, primarySlow: this.primarySlow(settings.primaryModel) });
      const snap: Snapshot = { checkedAt: Date.now(), ollama: { installed: Boolean(version) || Boolean(executable), executable, running: Boolean(version), version }, installed, hw, choice };
      this.snap = snap;
      return snap;
    })().finally(() => { this.refreshing = null; });
    return this.refreshing;
  }

  /** Sync availability for UI decisions (uses the last check). */
  isAvailable(): boolean {
    return Boolean(this.snap?.ollama.running && this.snap.choice.model);
  }

  async ensureOllamaRunning(): Promise<boolean> {
    const s = await this.refresh();
    if (s.ollama.running) return true;
    if (!s.ollama.executable) return false;
    logger.info('starting ollama');
    const ok = await startOllama(s.ollama.executable, this.client);
    await this.refresh(true);
    return ok;
  }

  status(): LocalAIStatus {
    const s = this.snap;
    const settings = this.settings();
    const hw = s?.hw;
    const sizeMb = (m: string) => (s?.installed.has(normaliseTag(m)) ? Math.round((s.installed.get(normaliseTag(m)) ?? 0) / 1024 / 1024) : null);
    const choice = s?.choice;
    const active = s?.ollama.running && choice?.model && choice.tier !== 'none'
      ? { model: choice.model, label: modelLabel(choice.model), tier: choice.tier as 'primary' | 'lightweight', reason: choice.reason, acceleration: this.gpuActive === null ? choice.acceleration : this.gpuActive ? ('gpu' as const) : ('cpu' as const) }
      : null;
    const localState: LocalAIStatus['state'] = !s ? 'not_running' : !s.ollama.installed ? 'not_installed' : !s.ollama.running ? 'not_running' : !active ? 'no_model' : active.tier === 'primary' ? 'ready' : 'lightweight';
    const cloud = this.activeCloud();
    const state: LocalAIStatus['state'] = settings.provider === 'cloud' ? (!cloud ? 'online_not_configured' : this.onlineError ? 'online_error' : 'online') : localState;
    const onLat = [...this.onlineLatency].sort((a, b) => a - b);
    const lat = active ? (this.tryRepo()?.recentAIMetrics(active.model, 10) ?? []).filter((m) => m.ok).map((m) => m.ms).sort((a, b) => a - b) : [];
    const connections = this.connections();
    return {
      state,
      provider: settings.provider,
      online: {
        available: true,
        configured: Boolean(cloud),
        provider: cloud?.provider ?? null,
        providerLabel: cloud ? cloud.connection.label : null,
        keyHint: cloud?.connection.keyHint ?? null,
        keySource: cloud?.connection.keySource ?? null,
        model: cloud?.model ?? '',
        lastError: this.onlineError,
        encryption: !cloud ? null : cloud.connection.keySource === 'environment' ? 'environment' : this.cipher().kind,
        pdfCapable: Boolean(cloud?.connection.pdf),
        connections,
      },
      localAvailable: this.localAvailable(),
      ollama: { installed: s?.ollama.installed ?? false, running: s?.ollama.running ?? false, version: s?.ollama.version ?? null, url: this.client.baseUrl },
      models: [
        { role: 'primary', name: settings.primaryModel, label: modelLabel(settings.primaryModel), installed: sizeMb(settings.primaryModel) !== null, sizeMb: sizeMb(settings.primaryModel) },
        { role: 'fallback', name: settings.fallbackModel, label: modelLabel(settings.fallbackModel), installed: sizeMb(settings.fallbackModel) !== null, sizeMb: sizeMb(settings.fallbackModel) },
      ],
      active,
      hardware: {
        cpu: hw?.cpu.model ?? os.cpus()[0]?.model ?? 'Unknown CPU',
        cores: hw?.cpu.cores ?? 0,
        threads: hw?.cpu.threads ?? 0,
        ramMb: hw?.ram.totalMb ?? Math.round(os.totalmem() / 1048576),
        freeRamMb: hw?.ram.freeMb ?? Math.round(os.freemem() / 1048576),
        gpu: hw?.bestGpu?.name ?? hw?.gpus[0]?.name ?? null,
        vramMb: hw?.bestGpu?.vramMb ?? null,
        integratedOnly: Boolean(hw && !hw.bestGpu && hw.gpus.length > 0),
        os: `${os.type()} ${os.release()}`,
      },
      notice: this.notice,
      latencyMs: settings.provider === 'cloud' ? (onLat.length ? onLat[Math.floor(onLat.length / 2)] : null) : lat.length ? lat[Math.floor(lat.length / 2)] : null,
      settings,
      pull: this.pullState,
      checkedAt: s ? new Date(s.checkedAt).toISOString() : null,
    };
  }

  /**
   * Runs a task on the local model. Order: cache → selected model → (on failure of the
   * primary) lightweight model. Never sends anything anywhere except Ollama on this computer.
   */
  async generate<I, O>(task: AITask<I, O>, input: I, opts: { cache?: boolean; document?: { mimeType: string; base64: string } } = {}): Promise<GenerateResult<O>> {
    const settings0 = this.settings();
    if (settings0.provider === 'cloud' || opts.document) {
      try {
        return await this.generateOnline(task, input, opts);
      } catch (err) {
        // Online → Local is allowed (it keeps data on the computer); never the other way round.
        const kind = err instanceof AIError ? err.kind : 'unavailable';
        if (opts.document || !this.localAvailable() || kind === 'online_not_configured') throw err;
        const snap = await this.refresh().catch(() => null);
        if (!snap?.ollama.running || !snap.choice.model) throw err;
        const r = await this.generateLocal(task, input, opts);
        return { ...r, notice: `${userMessageForAI(kind, providerLabel(this.activeCloud()?.provider))} Local AI was used instead.` };
      }
    }
    return this.generateLocal(task, input, opts);
  }

  /** The user's online provider (Online mode). Same prompts, schema, validation and retry as local. */
  private async generateOnline<I, O>(task: AITask<I, O>, input: I, opts: { cache?: boolean; document?: { mimeType: string; base64: string } }): Promise<GenerateResult<O>> {
    const settings = this.settings();
    const cloud = this.activeCloud();
    if (!cloud) throw new AIError('online_not_configured', 'Online mode needs an API key.');
    if (opts.document && !cloud.connection.pdf) throw new AIError('unavailable', `${cloud.connection.label} cannot read PDF files.`);
    const { provider, model } = cloud;
    const client = this.cloudClient(provider);
    const label = cloud.connection.label;
    const userPrompt = task.buildUser(input);
    const key = createHash('sha256').update(JSON.stringify(['cloud', provider, task.name, model, settings.temperature, settings.responseLength, task.system, userPrompt, opts.document ? createHash('sha256').update(opts.document.base64).digest('hex') : null])).digest('hex');
    if (opts.cache !== false) {
      const hit = this.repo().getCachedAI(key);
      if (hit !== undefined) {
        const parsed = task.schema.safeParse(hit);
        if (parsed.success) return { output: parsed.data, model, tier: 'primary', cached: true, ms: 0, notice: null, via: provider };
      }
    }
    const started = Date.now();
    const metric = `${provider}:${model}`;
    try {
      const output = await runTask(
        async (req) => {
          // contact details never leave the computer in prompt text; placeholders are restored locally
          const redacted = redactContactDetails(req.user);
          const raw = await client.generate({
            model, system: req.system, user: redacted.text, jsonSchema: req.jsonSchema, temperature: req.temperature ?? settings.temperature,
            // generous: newer models spend part of the budget on internal reasoning
            maxTokens: Math.max(2048, (req.maxTokens ?? 1500) * 3), document: opts.document, timeoutMs: opts.document ? 120_000 : 90_000,
          });
          return redacted.restore(raw);
        },
        task,
        input,
        { maxTokensScale: LENGTH_SCALE[settings.responseLength], temperature: Math.min(settings.temperature, task.temperature ?? 1) },
      );
      const ms = Date.now() - started;
      this.onlineLatency = [...this.onlineLatency.slice(-9), ms];
      this.onlineError = null;
      this.repo().recordAIMetric(metric, task.name, ms, true);
      if (opts.cache !== false) this.repo().putCachedAI(key, task.name, metric, output);
      return { output, model, tier: 'primary', cached: false, ms, notice: null, via: provider };
    } catch (err) {
      this.repo().recordAIMetric(metric, task.name, Date.now() - started, false);
      const kind = err instanceof AIError ? err.kind : 'unavailable';
      if (kind !== 'malformed_output') this.onlineError = userMessageForAI(kind, label);
      logger.warn('online ai request failed', { task: task.name, provider, model, kind });
      throw err instanceof AIError ? err : new AIError('unavailable', `${label} request failed.`);
    }
  }

  private async generateLocal<I, O>(task: AITask<I, O>, input: I, opts: { cache?: boolean } = {}): Promise<GenerateResult<O>> {
    if (!this.localAvailable()) throw new AIError('online_not_configured', 'This edition uses Online mode only.');
    let s = await this.refresh();
    if (!s.ollama.running) {
      const settings = this.settings();
      if (s.ollama.executable && settings.autoStartOllama) await this.ensureOllamaRunning();
      s = await this.refresh();
      if (!s.ollama.running) throw new AIError(s.ollama.installed ? 'not_running' : 'not_installed', 'Local AI unavailable. Please start Ollama or check your local model installation.');
    }
    if (!s.choice.model) throw new AIError('model_missing', 'No local AI model is downloaded.');
    const settings = this.settings();
    const order = [s.choice.model];
    const other = s.choice.tier === 'primary' ? settings.fallbackModel : null;
    if (other && s.installed.has(normaliseTag(other))) order.push(other);

    const userPrompt = task.buildUser(input);
    let lastErr: unknown = null;
    for (const [idx, model] of order.entries()) {
      const tier: 'primary' | 'lightweight' = model === settings.primaryModel && idx === 0 && s.choice.tier === 'primary' ? 'primary' : 'lightweight';
      const key = createHash('sha256').update(JSON.stringify([task.name, model, settings.temperature, settings.responseLength, task.system, userPrompt])).digest('hex');
      if (opts.cache !== false) {
        const hit = this.repo().getCachedAI(key);
        if (hit !== undefined) {
          const parsed = task.schema.safeParse(hit);
          if (parsed.success) return { output: parsed.data, model, tier, cached: true, ms: 0, notice: idx > 0 ? this.notice : null, via: 'local' };
        }
      }
      await this.unloadOthers(model);
      const started = Date.now();
      try {
        const output = await runTask(
          (req) => this.client.chat({
            model, system: req.system, user: req.user, format: req.jsonSchema, temperature: req.temperature ?? settings.temperature, numPredict: req.maxTokens ?? 1500,
            numCtx: s.choice.numCtx, keepAlive: '15m', timeoutMs: tier === 'primary' ? 240_000 : 180_000,
          }),
          task,
          input,
          { maxTokensScale: LENGTH_SCALE[settings.responseLength], temperature: Math.min(settings.temperature, task.temperature ?? 1) },
        );
        const ms = Date.now() - started;
        this.repo().recordAIMetric(model, task.name, ms, true);
        if (opts.cache !== false) this.repo().putCachedAI(key, task.name, model, output);
        if (tier === 'primary') { this.primaryFailedAt = null; this.notice = null; }
        void this.checkGpu(model);
        return { output, model, tier, cached: false, ms, notice: idx > 0 ? this.notice : null, via: 'local' };
      } catch (err) {
        this.repo().recordAIMetric(model, task.name, Date.now() - started, false);
        lastErr = err;
        const kind = err instanceof AIError ? err.kind : 'unavailable';
        logger.warn('local ai request failed', { task: task.name, model, kind });
        const canFallBack = idx === 0 && order.length > 1 && kind !== 'not_running';
        if (!canFallBack) break;
        // The primary model failed: free its memory, remember it, and retry on the lightweight model.
        this.primaryFailedAt = Date.now();
        this.notice = 'Switched to Lightweight AI mode because your system could not efficiently run the primary model.';
        await this.client.unload(model);
        this.snap = null;
      }
    }
    throw lastErr instanceof AIError ? lastErr : new AIError('unavailable', 'Local AI unavailable.');
  }

  private async unloadOthers(model: string) {
    try {
      const loaded = await this.client.ps();
      for (const m of loaded) if (normaliseTag(m.name) !== normaliseTag(model)) await this.client.unload(m.name);
    } catch { /* ps unsupported or Ollama busy — not critical */ }
  }

  private async checkGpu(model: string) {
    try {
      const m = (await this.client.ps()).find((x) => normaliseTag(x.name) === normaliseTag(model));
      if (m) this.gpuActive = m.sizeVram > 0;
    } catch { /* ignore */ }
  }

  clearNotice() {
    this.notice = null;
  }

  // ---- model downloads (internet needed only here, and only when the user clicks Download) ----
  pull(): PullState | null {
    return this.pullState;
  }

  startPull(model: string): PullState {
    if (this.pullState && (this.pullState.status === 'downloading' || this.pullState.status === 'verifying')) throw new AIError('unavailable', 'A model download is already in progress.');
    const ctrl = new AbortController();
    this.pullAbort = ctrl;
    const state: PullState = { model, status: 'downloading', message: 'Starting download…', completed: 0, total: 0, percent: 0, error: null, startedAt: new Date().toISOString() };
    this.pullState = state;
    void (async () => {
      try {
        if (!(await this.ensureOllamaRunning())) throw new Error('Ollama is not running.');
        await this.client.pull(model, (p) => {
          state.message = p.status;
          if (p.total) { state.total = p.total; state.completed = p.completed ?? 0; state.percent = Math.min(100, Math.round(((p.completed ?? 0) / p.total) * 100)); }
          if (/verifying|writing|success/i.test(p.status)) state.status = 'verifying';
        }, ctrl.signal);
        state.status = 'done';
        state.percent = 100;
        state.message = 'Download complete.';
        await this.refresh(true);
      } catch (err) {
        state.status = ctrl.signal.aborted ? 'cancelled' : 'error';
        state.error = ctrl.signal.aborted ? null : (err as Error).message || 'Download failed.';
        state.message = ctrl.signal.aborted ? 'Download cancelled.' : 'Download failed.';
      }
    })();
    return state;
  }

  cancelPull() {
    this.pullAbort?.abort();
  }
}

// ---------------------------------------------------------------------------

let service: AIService | null = null;

export function initAI(repo: () => Repository, run?: CommandRunner): AIService {
  service = new AIService(repo, new OllamaClient(env().ollamaUrl), run);
  return service;
}

export function ai(): AIService {
  if (!service) throw new Error('AI service not initialised');
  return service;
}

export function setAIServiceForTests(s: AIService | null) {
  service = s;
}
