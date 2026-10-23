import type { CloudProviderId } from '@resumeforge/shared';
import { AIError } from '../../lib/errors';
import { GeminiClient } from '../gemini';
import { chatModels, providerMeta, providerSpec, urlFor, type ProviderSpec } from './registry';

export interface CloudRequest {
  model: string;
  system: string;
  user: string;
  /** JSON schema of the expected answer (used where the provider supports it) */
  jsonSchema?: Record<string, unknown>;
  temperature: number;
  maxTokens: number;
  /** a document the model reads directly (resume PDF re-read) */
  document?: { mimeType: string; base64: string };
  timeoutMs: number;
}

export interface CloudClient {
  readonly provider: CloudProviderId;
  /** chat models the key can use; throws a typed AIError when the key is rejected */
  listModels(timeoutMs?: number): Promise<string[]>;
  /** returns the model's text answer (expected to be JSON) */
  generate(req: CloudRequest): Promise<string>;
  /** the provider can read PDFs */
  readonly pdf: boolean;
}

// ---------------------------------------------------------------------------
// HTTP + error mapping
// ---------------------------------------------------------------------------

interface HttpResult {
  status: number;
  body: unknown;
}

async function http(url: string, init: { method?: string; headers: Record<string, string>; body?: unknown; timeoutMs: number }, label: string): Promise<HttpResult> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeoutMs);
  try {
    const res = await fetch(url, {
      method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
      headers: { ...(init.body === undefined ? {} : { 'content-type': 'application/json' }), ...init.headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: ctrl.signal,
      redirect: 'error',
    });
    const text = await res.text();
    let body: unknown = text;
    try { body = text ? JSON.parse(text) : null; } catch { /* keep text */ }
    return { status: res.status, body };
  } catch {
    if (ctrl.signal.aborted) throw new AIError('timeout', `${label} took too long to respond.`);
    throw new AIError('online_unreachable', `Could not reach ${label}. Check your internet connection.`);
  } finally {
    clearTimeout(timer);
  }
}

export function errorText(body: unknown): string {
  if (!body) return '';
  if (typeof body === 'string') return body.slice(0, 300);
  const b = body as Record<string, unknown>;
  const e = (b.error ?? b) as Record<string, unknown> | string;
  if (typeof e === 'string') return e.slice(0, 300);
  return String(e?.message ?? e?.status ?? e?.type ?? b.message ?? b.detail ?? '').slice(0, 300);
}

/** HTTP status + body → typed error with a message the user can act on. */
export function classifyHttpError(status: number, body: unknown, label: string): AIError {
  const msg = errorText(body);
  if (/api.?key.*(not valid|invalid|incorrect)|invalid.?api.?key|API_KEY_INVALID|authentication|unauthori[sz]ed|ACCESS_TOKEN_TYPE_UNSUPPORTED/i.test(msg) && status < 500) return new AIError('online_auth', `${label} rejected the API key.`);
  if (status === 401 || status === 403) return new AIError('online_auth', `${label} rejected the API key.`);
  if (status === 402 || /insufficient.?(credit|balance|quota|funds)|billing|payment required/i.test(msg)) return new AIError('online_quota', `${label}: the account has no credit left.`);
  if (status === 429 || /RESOURCE_EXHAUSTED|rate.?limit|quota/i.test(msg)) return new AIError('online_quota', `${label}: quota or rate limit reached.`);
  if (status === 404 || /model.*(not.?found|does not exist|not available|unknown)|no such model/i.test(msg)) return new AIError('model_missing', `${label}: this model is not available for your key.`);
  if (/safety|content.?(filter|policy)|blocked/i.test(msg) && status === 400) return new AIError('online_blocked', `${label} declined this request.`);
  if (status >= 500) return new AIError('online_unreachable', `${label} is temporarily unavailable.`);
  return new AIError('unavailable', `${label} error (${status})${msg ? `: ${msg.slice(0, 160)}` : ''}`);
}

function listFrom(body: unknown): string[] {
  if (Array.isArray(body)) return body.map((m) => String((m as { id?: string; name?: string })?.id ?? (m as { name?: string })?.name ?? '')).filter(Boolean);
  const b = body as { data?: unknown[]; models?: unknown[] } | null;
  const arr = b?.data ?? b?.models ?? [];
  return arr.map((m) => {
    const x = m as { id?: string; name?: string; endpoints?: string[]; capabilities?: { completion_chat?: boolean } };
    if (x.capabilities && x.capabilities.completion_chat === false) return '';
    if (Array.isArray(x.endpoints) && !x.endpoints.includes('chat')) return '';
    return String(x.id ?? x.name ?? '');
  }).filter(Boolean);
}

/** Object schemas for strict providers: only portable keywords, closed objects. */
export function portableSchema(schema: unknown): unknown {
  const KEEP = new Set(['type', 'properties', 'required', 'items', 'enum', 'description', 'anyOf']);
  if (Array.isArray(schema)) return schema.map(portableSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (!KEEP.has(k)) continue;
    if (k === 'properties' && v && typeof v === 'object') out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, portableSchema(pv)]));
    else out[k] = portableSchema(v);
  }
  if (out.type === 'object') out.additionalProperties = false;
  return out;
}

// ---------------------------------------------------------------------------
// OpenAI Chat Completions (OpenAI, Groq, Mistral, OpenRouter, DeepSeek, xAI, Together,
// Cohere compatibility API, Fireworks, Cerebras, any OpenAI-compatible server)
// ---------------------------------------------------------------------------

class OpenAIWireClient implements CloudClient {
  readonly pdf: boolean;
  private label: string;
  constructor(readonly provider: CloudProviderId, private readonly spec: ProviderSpec, private readonly key: string) {
    this.label = providerMeta(provider).label;
    this.pdf = provider === 'openai';
  }

  private headers() {
    return { authorization: `Bearer ${this.key}`, ...(this.spec.extraHeaders ?? {}) };
  }

  async listModels(timeoutMs = 12_000): Promise<string[]> {
    if (this.spec.keyInfo) {
      // a key-info endpoint answers even when the model list is public
      const r = await http(urlFor(this.spec, this.spec.keyInfo), { headers: this.headers(), timeoutMs }, this.label);
      if (r.status !== 200) throw classifyHttpError(r.status, r.body, this.label);
    }
    const r = await http(urlFor(this.spec, this.spec.models), { headers: this.headers(), timeoutMs }, this.label);
    if (r.status !== 200) throw classifyHttpError(r.status, r.body, this.label);
    return chatModels(listFrom(r.body));
  }

  async generate(req: CloudRequest): Promise<string> {
    const userContent: unknown = req.document && this.pdf
      ? [{ type: 'file', file: { filename: 'resume.pdf', file_data: `data:${req.document.mimeType};base64,${req.document.base64}` } }, { type: 'text', text: req.user }]
      : req.user;
    const body: Record<string, unknown> = {
      model: req.model,
      messages: [{ role: 'system', content: req.system }, { role: 'user', content: userContent }],
      temperature: req.temperature,
      [this.spec.maxTokensField]: req.maxTokens,
    };
    if (this.spec.json === 'object') body.response_format = { type: 'json_object' };
    if (this.spec.json === 'schema' && req.jsonSchema) body.response_format = { type: 'json_schema', json_schema: { name: 'answer', schema: portableSchema(req.jsonSchema) } };

    // Models differ in the parameters they accept: adapt once per rejected parameter.
    for (let attempt = 0; attempt < 4; attempt++) {
      const r = await http(urlFor(this.spec, '/chat/completions'), { headers: this.headers(), body, timeoutMs: req.timeoutMs }, this.label);
      if (r.status === 200) return this.textOf(r.body);
      const msg = errorText(r.body);
      if (r.status === 400 || r.status === 422) {
        if (/max_tokens/.test(msg) && 'max_tokens' in body) { body.max_completion_tokens = body.max_tokens; delete body.max_tokens; continue; }
        if (/max_completion_tokens/.test(msg) && 'max_completion_tokens' in body) { body.max_tokens = body.max_completion_tokens; delete body.max_completion_tokens; continue; }
        if (/temperature/i.test(msg) && 'temperature' in body) { delete body.temperature; continue; }
        if (/response_format|json_object|json_schema|json mode/i.test(msg) && 'response_format' in body) { delete body.response_format; continue; }
      }
      throw classifyHttpError(r.status, r.body, this.label);
    }
    throw new AIError('unavailable', `${this.label} did not accept the request.`);
  }

  private textOf(body: unknown): string {
    const b = body as { choices?: Array<{ message?: { content?: unknown; refusal?: string }; finish_reason?: string }> };
    const choice = b?.choices?.[0];
    const c = choice?.message?.content;
    const text = typeof c === 'string' ? c : Array.isArray(c) ? c.map((p) => (typeof p === 'string' ? p : (p as { text?: string })?.text ?? '')).join('') : '';
    if (!text.trim()) {
      if (choice?.message?.refusal) throw new AIError('online_blocked', `${this.label} declined this request.`);
      if (choice?.finish_reason === 'length') throw new AIError('malformed_output', `${this.label} ran out of output space before answering.`);
      throw new AIError('malformed_output', `Empty response from ${this.label}.`);
    }
    return text;
  }
}

// ---------------------------------------------------------------------------
// Anthropic Messages API
// ---------------------------------------------------------------------------

const ANTHROPIC_VERSION = '2023-06-01';

class AnthropicClient implements CloudClient {
  readonly provider = 'anthropic' as const;
  readonly pdf = true;
  private label = 'Anthropic Claude';
  constructor(private readonly spec: ProviderSpec, private readonly key: string) {}

  private headers() {
    return { 'x-api-key': this.key, 'anthropic-version': ANTHROPIC_VERSION };
  }

  async listModels(timeoutMs = 12_000): Promise<string[]> {
    const r = await http(urlFor(this.spec, this.spec.models), { headers: this.headers(), timeoutMs }, this.label);
    if (r.status !== 200) throw classifyHttpError(r.status, r.body, this.label);
    return chatModels(listFrom(r.body));
  }

  async generate(req: CloudRequest): Promise<string> {
    const content: unknown[] = [];
    if (req.document) content.push({ type: 'document', source: { type: 'base64', media_type: req.document.mimeType, data: req.document.base64 } });
    content.push({ type: 'text', text: req.user });
    const body: Record<string, unknown> = {
      model: req.model,
      system: req.system,
      max_tokens: req.maxTokens,
      temperature: req.temperature,
      messages: [{ role: 'user', content }],
    };
    if (req.jsonSchema) body.output_config = { format: { type: 'json_schema', schema: portableSchema(req.jsonSchema) } };
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await http(urlFor(this.spec, '/v1/messages'), { headers: this.headers(), body, timeoutMs: req.timeoutMs }, this.label);
      if (r.status === 200) {
        const b = r.body as { content?: Array<{ type?: string; text?: string }>; stop_reason?: string };
        const text = (b?.content ?? []).filter((p) => p.type === 'text').map((p) => p.text ?? '').join('');
        if (!text.trim()) {
          if (b?.stop_reason === 'max_tokens') throw new AIError('malformed_output', 'Claude ran out of output space before answering.');
          if (b?.stop_reason === 'refusal') throw new AIError('online_blocked', 'Claude declined this request.');
          throw new AIError('malformed_output', 'Empty response from Claude.');
        }
        return text;
      }
      const msg = errorText(r.body);
      if (r.status === 400) {
        // older models / API versions: fall back to JSON by instruction only
        if (/output_config|json_schema|schema|format/i.test(msg) && 'output_config' in body) { delete body.output_config; continue; }
        if (/temperature/i.test(msg) && 'temperature' in body) { delete body.temperature; continue; }
      }
      throw classifyHttpError(r.status, r.body, this.label);
    }
    throw new AIError('unavailable', 'Claude did not accept the request.');
  }
}

// ---------------------------------------------------------------------------
// Perplexity Agent API (OpenAI Responses format)
// ---------------------------------------------------------------------------

class PerplexityClient implements CloudClient {
  readonly provider = 'perplexity' as const;
  readonly pdf = false;
  private label = 'Perplexity';
  constructor(private readonly spec: ProviderSpec, private readonly key: string) {}

  private headers() {
    return { authorization: `Bearer ${this.key}` };
  }

  async listModels(timeoutMs = 12_000): Promise<string[]> {
    // the model list does not prove the key works: make a tiny request first
    const probe = await http(urlFor(this.spec, '/v1/responses'), { headers: this.headers(), body: { model: this.spec.fallbackModel, input: 'Reply with OK.', max_output_tokens: 16 }, timeoutMs }, this.label);
    if (probe.status !== 200) throw classifyHttpError(probe.status, probe.body, this.label);
    const r = await http(urlFor(this.spec, this.spec.models), { headers: this.headers(), timeoutMs }, this.label);
    return r.status === 200 ? chatModels(listFrom(r.body)) : [this.spec.fallbackModel];
  }

  async generate(req: CloudRequest): Promise<string> {
    const r = await http(urlFor(this.spec, '/v1/responses'), {
      headers: this.headers(),
      body: { model: req.model, instructions: req.system, input: req.user, max_output_tokens: req.maxTokens, temperature: req.temperature },
      timeoutMs: req.timeoutMs,
    }, this.label);
    if (r.status !== 200) throw classifyHttpError(r.status, r.body, this.label);
    const b = r.body as { output_text?: string; output?: Array<{ type?: string; content?: Array<{ type?: string; text?: string }> }> };
    const text = b?.output_text ?? (b?.output ?? []).filter((o) => o.type === 'message').flatMap((o) => o.content ?? []).filter((c) => c.type === 'output_text' || c.type === 'text').map((c) => c.text ?? '').join('');
    if (!text?.trim()) throw new AIError('malformed_output', 'Empty response from Perplexity.');
    return text;
  }
}

// ---------------------------------------------------------------------------
// Gemini (native generateContent; "AQ." auth keys may need the OpenAI-compatible endpoint)
// ---------------------------------------------------------------------------

class GeminiCloudClient implements CloudClient {
  readonly provider = 'gemini' as const;
  readonly pdf = true;
  private native: GeminiClient;
  constructor(spec: ProviderSpec, key: string) {
    this.native = new GeminiClient(() => key, spec.baseUrl);
  }
  listModels(timeoutMs?: number) {
    return this.native.listModels(timeoutMs);
  }
  generate(req: CloudRequest) {
    return this.native.generate({ model: req.model, system: req.system, user: req.user, jsonSchema: req.jsonSchema, temperature: req.temperature, maxOutputTokens: req.maxTokens, inline: req.document, timeoutMs: req.timeoutMs });
  }
}

/** Gemini through Google's OpenAI-compatible endpoint (fallback for keys the native API refuses). */
function geminiCompat(spec: ProviderSpec, key: string): CloudClient {
  const compat: ProviderSpec = { ...spec, wire: 'openai', baseUrl: `${spec.baseUrl}/v1beta/openai`, models: '/models', json: 'object' };
  const c = new OpenAIWireClient('gemini', compat, key);
  return { provider: 'gemini', pdf: false, listModels: async (t) => (await c.listModels(t)).map((m) => m.replace(/^models\//, '')).filter((m) => /^gemini/i.test(m)), generate: (r) => c.generate(r) };
}

export type ClientVariant = 'native' | 'openai-compat';

export function createCloudClient(provider: CloudProviderId, key: string, opts: { baseUrl?: string | null; variant?: ClientVariant } = {}): CloudClient {
  const spec = providerSpec(provider, opts.baseUrl);
  switch (spec.wire) {
    case 'anthropic': return new AnthropicClient(spec, key);
    case 'gemini': return opts.variant === 'openai-compat' ? geminiCompat(spec, key) : new GeminiCloudClient(spec, key);
    case 'perplexity': return new PerplexityClient(spec, key);
    default: return new OpenAIWireClient(provider, spec, key);
  }
}
