import { AIError } from '../lib/errors';

/**
 * Google Gemini client — used ONLY when the user turns on Online mode and enters
 * their own API key. Nothing is sent to Google otherwise.
 *
 * REST: POST {base}/v1beta/models/{model}:generateContent  (x-goog-api-key header)
 */

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
/** fast, cost-efficient stable model (user can change it in Settings) */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export interface GeminiRequest {
  model: string;
  system: string;
  user: string;
  /** JSON schema for structured output */
  jsonSchema?: Record<string, unknown>;
  temperature: number;
  maxOutputTokens: number;
  /** a document sent as inline data (e.g. a resume PDF) */
  inline?: { mimeType: string; base64: string };
  timeoutMs: number;
}

interface GeminiResponse {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> }; finishReason?: string }>;
  promptFeedback?: { blockReason?: string };
  error?: { code?: number; message?: string; status?: string };
}

/** HTTP status / error body → typed error with a message the user can act on. */
export function classifyGeminiError(status: number, body: GeminiResponse | null): AIError {
  const msg = body?.error?.message ?? '';
  const st = body?.error?.status ?? '';
  if (status === 400 && /api key not valid|API_KEY_INVALID/i.test(msg + st)) return new AIError('online_auth', 'The Gemini API key is not valid.');
  if (status === 401 || status === 403) return new AIError('online_auth', 'The Gemini API key was rejected (check that it is correct and the Generative Language API is enabled).');
  if (status === 429 || /RESOURCE_EXHAUSTED|quota/i.test(st + msg)) return new AIError('online_quota', 'The Gemini API quota or rate limit was reached.');
  if (status === 404) return new AIError('model_missing', 'This Gemini model is not available for your API key.');
  if (status >= 500) return new AIError('online_unreachable', 'Gemini is temporarily unavailable.');
  return new AIError('unavailable', `Gemini error (${status})${msg ? `: ${msg.slice(0, 160)}` : ''}`);
}

/** Gemini's structured output accepts a subset of JSON Schema: drop keywords it does not know. */
export function toGeminiSchema(schema: unknown): unknown {
  const KEEP = new Set(['type', 'properties', 'required', 'items', 'enum', 'description', 'minItems', 'maxItems', 'minimum', 'maximum', 'nullable', 'format', 'additionalProperties', 'anyOf']);
  if (Array.isArray(schema)) return schema.map(toGeminiSchema);
  if (!schema || typeof schema !== 'object') return schema;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(schema as Record<string, unknown>)) {
    if (!KEEP.has(k)) continue;
    if (k === 'properties' && v && typeof v === 'object') out[k] = Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([pk, pv]) => [pk, toGeminiSchema(pv)]));
    else if (k === 'additionalProperties') continue;
    else out[k] = toGeminiSchema(v);
  }
  return out;
}

export class GeminiClient {
  constructor(private readonly key: () => string | null, readonly baseUrl: string = GEMINI_BASE_URL) {}

  private headers(): Record<string, string> {
    const k = this.key();
    if (!k) throw new AIError('online_not_configured', 'Online mode needs a Gemini API key. Add it in Settings → AI.');
    return { 'content-type': 'application/json', 'x-goog-api-key': k };
  }

  private async post(path: string, body: unknown, timeoutMs: number): Promise<GeminiResponse> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}${path}`, { method: 'POST', headers: this.headers(), body: JSON.stringify(body), signal: ctrl.signal });
    } catch (err) {
      if (err instanceof AIError) throw err;
      if (ctrl.signal.aborted) throw new AIError('timeout', 'Gemini took too long to respond.');
      throw new AIError('online_unreachable', 'Could not reach Gemini. Check your internet connection.');
    } finally {
      clearTimeout(timer);
    }
    let data: GeminiResponse | null = null;
    try { data = (await res.json()) as GeminiResponse; } catch { data = null; }
    if (!res.ok) throw classifyGeminiError(res.status, data);
    return data ?? {};
  }

  async generate(req: GeminiRequest): Promise<string> {
    const parts: Array<Record<string, unknown>> = [];
    if (req.inline) parts.push({ inlineData: { mimeType: req.inline.mimeType, data: req.inline.base64 } });
    parts.push({ text: req.user });
    const generationConfig: Record<string, unknown> = { temperature: req.temperature, maxOutputTokens: req.maxOutputTokens, responseMimeType: 'application/json' };
    if (req.jsonSchema) generationConfig.responseJsonSchema = toGeminiSchema(req.jsonSchema);
    const body = { systemInstruction: { parts: [{ text: req.system }] }, contents: [{ role: 'user', parts }], generationConfig };
    const path = `/v1beta/models/${encodeURIComponent(req.model)}:generateContent`;
    let data: GeminiResponse;
    try {
      data = await this.post(path, body, req.timeoutMs);
    } catch (err) {
      // older/newer API versions may not accept the schema field — retry with JSON mode only
      if (err instanceof AIError && err.kind === 'unavailable' && /schema|responseJsonSchema|Unknown name/i.test(err.message) && req.jsonSchema) {
        delete generationConfig.responseJsonSchema;
        data = await this.post(path, body, req.timeoutMs);
      } else throw err;
    }
    if (data.promptFeedback?.blockReason) throw new AIError('online_blocked', `Gemini declined this request (${data.promptFeedback.blockReason}).`);
    const cand = data.candidates?.[0];
    const text = (cand?.content?.parts ?? []).filter((p) => !p.thought && typeof p.text === 'string').map((p) => p.text).join('');
    if (!text.trim()) {
      if (cand?.finishReason === 'MAX_TOKENS') throw new AIError('malformed_output', 'Gemini ran out of output space before answering.');
      if (cand?.finishReason && /SAFETY|BLOCK|PROHIBITED|RECITATION/.test(cand.finishReason)) throw new AIError('online_blocked', `Gemini declined this request (${cand.finishReason}).`);
      throw new AIError('malformed_output', 'Empty response from Gemini.');
    }
    return text;
  }

  /** Lists models the key can use for generateContent (also validates the key). */
  async listModels(timeoutMs = 10_000): Promise<string[]> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(`${this.baseUrl}/v1beta/models?pageSize=200`, { headers: this.headers(), signal: ctrl.signal });
    } catch (err) {
      if (err instanceof AIError) throw err;
      throw new AIError('online_unreachable', 'Could not reach Gemini. Check your internet connection.');
    } finally {
      clearTimeout(timer);
    }
    const data = (await res.json().catch(() => null)) as { models?: Array<{ name?: string; supportedGenerationMethods?: string[] }> } & GeminiResponse | null;
    if (!res.ok) throw classifyGeminiError(res.status, data);
    return (data?.models ?? [])
      .filter((m) => (m.supportedGenerationMethods ?? ['generateContent']).includes('generateContent'))
      .map((m) => String(m.name ?? '').replace(/^models\//, ''))
      .filter((n) => /^gemini/i.test(n) && !/(tts|image|live|embedding|audio|transcribe|banana|omni)/i.test(n));
  }
}
