import { CLOUD_PROVIDERS, type CloudProviderId } from '@resumeforge/shared';
import { env } from '../../config/env';

/**
 * Online AI providers (used only in Online mode, with the user's own API key).
 *
 * `wire` is the request format:
 *   openai     — OpenAI Chat Completions (most providers are compatible)
 *   anthropic  — Anthropic Messages API
 *   gemini     — Google Gemini generateContent
 *   perplexity — Perplexity Agent / Responses API
 */
export type Wire = 'openai' | 'anthropic' | 'gemini' | 'perplexity';

export interface ProviderSpec {
  id: CloudProviderId;
  wire: Wire;
  baseUrl: string;
  /** model list URL (relative to baseUrl unless absolute) */
  models: string;
  /** cheaper key check than listing models (relative to baseUrl) */
  keyInfo?: string;
  /** OpenAI-style JSON output: schema-constrained, JSON object mode, or prompt only */
  json: 'schema' | 'object' | 'none';
  /** newer OpenAI models want max_completion_tokens */
  maxTokensField: 'max_tokens' | 'max_completion_tokens';
  /** recommended models for resume work, best first (cheap, fast, good at JSON) */
  preferred: RegExp[];
  /** used when the model list cannot be read */
  fallbackModel: string;
  extraHeaders?: Record<string, string>;
}

const SPECS: Record<CloudProviderId, ProviderSpec> = {
  openai: { id: 'openai', wire: 'openai', baseUrl: 'https://api.openai.com/v1', models: '/models', json: 'object', maxTokensField: 'max_completion_tokens', preferred: [/^gpt-6-luna$/, /^gpt-5\.\d+-mini$/, /^gpt-5-mini$/, /^gpt-4\.1-mini$/, /^gpt-4o-mini$/, /mini$/], fallbackModel: 'gpt-6-luna' },
  anthropic: { id: 'anthropic', wire: 'anthropic', baseUrl: 'https://api.anthropic.com', models: '/v1/models?limit=1000', json: 'schema', maxTokensField: 'max_tokens', preferred: [/^claude-haiku-5-5/, /haiku-5/, /haiku-4-5/, /haiku/, /sonnet/], fallbackModel: 'claude-haiku-5-5' },
  gemini: { id: 'gemini', wire: 'gemini', baseUrl: 'https://generativelanguage.googleapis.com', models: '/v1beta/models?pageSize=200', json: 'schema', maxTokensField: 'max_tokens', preferred: [/^gemini-3\.5-flash-lite$/, /flash-lite$/, /flash$/, /flash/], fallbackModel: 'gemini-3.5-flash-lite' },
  groq: { id: 'groq', wire: 'openai', baseUrl: 'https://api.groq.com/openai/v1', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/gpt-oss-20b$/, /gpt-oss-120b$/, /llama-3\.3-70b/, /qwen/i], fallbackModel: 'openai/gpt-oss-20b' },
  mistral: { id: 'mistral', wire: 'openai', baseUrl: 'https://api.mistral.ai/v1', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/^mistral-small-latest$/, /^mistral-small/, /^ministral-8b/, /^mistral-medium/], fallbackModel: 'mistral-small-latest' },
  openrouter: { id: 'openrouter', wire: 'openai', baseUrl: 'https://openrouter.ai/api/v1', models: '/models', keyInfo: '/key', json: 'object', maxTokensField: 'max_tokens', preferred: [/^openai\/gpt-oss-20b$/, /^google\/gemini-[\d.]+-flash-lite/, /^anthropic\/claude-haiku/, /^openai\/gpt-[\d.]+-mini$/], fallbackModel: 'openai/gpt-oss-20b', extraHeaders: { 'X-OpenRouter-Title': 'ResumeForge AI' } },
  deepseek: { id: 'deepseek', wire: 'openai', baseUrl: 'https://api.deepseek.com', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/^deepseek-flash$/, /^deepseek-chat$/, /^deepseek-v[\d.]+-flash/, /^deepseek/], fallbackModel: 'deepseek-flash' },
  xai: { id: 'xai', wire: 'openai', baseUrl: 'https://api.x.ai/v1', models: '/models', keyInfo: '/api-key', json: 'object', maxTokensField: 'max_tokens', preferred: [/^grok-4\.3$/, /mini/, /^grok-4/, /^grok/], fallbackModel: 'grok-4.3' },
  together: { id: 'together', wire: 'openai', baseUrl: 'https://api.together.ai/v1', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/gpt-oss-120b$/, /gpt-oss-20b$/, /Qwen3/i, /Llama-3/i], fallbackModel: 'openai/gpt-oss-120b' },
  perplexity: { id: 'perplexity', wire: 'perplexity', baseUrl: 'https://api.perplexity.ai', models: '/v1/models', json: 'none', maxTokensField: 'max_tokens', preferred: [/^perplexity\/sonar$/, /sonar$/, /sonar/], fallbackModel: 'perplexity/sonar' },
  cohere: { id: 'cohere', wire: 'openai', baseUrl: 'https://api.cohere.ai/compatibility/v1', models: 'https://api.cohere.com/v1/models?endpoint=chat&page_size=200', json: 'object', maxTokensField: 'max_tokens', preferred: [/^command-r7b/, /^command-a(?!.*(vision|reasoning))/, /^command/], fallbackModel: 'command-r7b-12-2024' },
  fireworks: { id: 'fireworks', wire: 'openai', baseUrl: 'https://api.fireworks.ai/inference/v1', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/gpt-oss-120b$/, /gpt-oss-20b$/, /llama/i, /qwen/i], fallbackModel: 'accounts/fireworks/models/gpt-oss-120b' },
  cerebras: { id: 'cerebras', wire: 'openai', baseUrl: 'https://api.cerebras.ai/v1', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [/^gpt-oss-120b$/, /qwen/i, /llama/i], fallbackModel: 'gpt-oss-120b' },
  custom: { id: 'custom', wire: 'openai', baseUrl: '', models: '/models', json: 'object', maxTokensField: 'max_tokens', preferred: [], fallbackModel: '' },
};

/** Spec with test overrides (env().providerBaseUrls) or the user's own base URL applied. */
export function providerSpec(id: CloudProviderId, customBase?: string | null): ProviderSpec {
  const spec = { ...SPECS[id] };
  const override = env().providerBaseUrls[id];
  if (override) {
    spec.baseUrl = override.replace(/\/+$/, '');
    // absolute model URLs (Cohere) follow the override in tests
    if (/^https?:/.test(spec.models)) spec.models = '/models';
  }
  if (id === 'custom') spec.baseUrl = (customBase ?? '').replace(/\/+$/, '');
  return spec;
}

export function urlFor(spec: ProviderSpec, p: string): string {
  return /^https?:/.test(p) ? p : `${spec.baseUrl}${p}`;
}

// ---------------------------------------------------------------------------
// Key detection
// ---------------------------------------------------------------------------

/**
 * Providers a key may belong to, most likely first. Most providers use a
 * distinctive prefix; keys without one (Mistral, Cohere, Together, some legacy
 * keys) are confirmed by asking each candidate's API which one accepts it.
 */
export function detectCandidates(rawKey: string): { candidates: CloudProviderId[]; byPrefix: boolean } {
  const k = rawKey.trim();
  const one = (id: CloudProviderId) => ({ candidates: [id], byPrefix: true });
  if (k.startsWith('sk-ant-')) return one('anthropic');
  if (k.startsWith('sk-or-')) return one('openrouter');
  if (k.startsWith('gsk_')) return one('groq');
  if (k.startsWith('xai-')) return one('xai');
  if (k.startsWith('pplx-')) return one('perplexity');
  if (k.startsWith('csk-')) return one('cerebras');
  if (k.startsWith('fw_')) return one('fireworks');
  if (k.startsWith('tgp_')) return one('together');
  if (k.startsWith('AIza') || k.startsWith('AQ.')) return one('gemini');
  if (k.startsWith('sk-')) {
    // OpenAI keys carry "T3BlbkFJ" (base64 of "OpenAI"); DeepSeek keys are sk- + 32 lowercase characters
    if (k.includes('T3BlbkFJ') || /^sk-(proj|svcacct|admin)-/.test(k)) return one('openai');
    if (/^sk-[a-z0-9]{32}$/.test(k)) return { candidates: ['deepseek', 'openai'], byPrefix: true };
    return { candidates: ['openai', 'deepseek'], byPrefix: false };
  }
  if (/^[a-f0-9]{64}$/i.test(k)) return { candidates: ['together', 'mistral', 'cohere'], byPrefix: false };
  if (/^[A-Za-z0-9]{40}$/.test(k)) return { candidates: ['cohere', 'mistral', 'together'], byPrefix: false };
  if (/^[A-Za-z0-9]{32}$/.test(k)) return { candidates: ['mistral', 'cohere', 'together'], byPrefix: false };
  return { candidates: ['mistral', 'cohere', 'together', 'openai'], byPrefix: false };
}

/** Text models suitable for resume work (drop embeddings, speech, images, moderation …). */
const NOT_CHAT = /(embed|whisper|tts|dall-e|image|moderation|audio|realtime|transcri|rerank|guard|search-preview|sora|computer-use|davinci|babbage|\bada\b|speech|ocr|veo|imagen|lyria|aqa|learnlm|banana|live|omni-moderation|vision-only|prompt-guard|playai|distil-whisper)/i;

export function chatModels(ids: string[]): string[] {
  return [...new Set(ids.map((x) => x.trim()).filter(Boolean))].filter((m) => !NOT_CHAT.test(m));
}

export function pickDefaultModel(spec: ProviderSpec, models: string[]): string {
  for (const re of spec.preferred) {
    const hit = models.filter((m) => re.test(m)).sort((a, b) => a.length - b.length)[0];
    if (hit) return hit;
  }
  return models[0] ?? spec.fallbackModel;
}

export function providerMeta(id: CloudProviderId) {
  return CLOUD_PROVIDERS[id];
}
