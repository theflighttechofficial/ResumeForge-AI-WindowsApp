/**
 * Cloud AI providers the user can connect with their own API key (Online mode).
 * The UI uses this catalog for labels and "get a key" links; the server holds the
 * endpoints and detection rules (server/src/ai/providers).
 */
export const CLOUD_PROVIDER_IDS = [
  'openai',
  'anthropic',
  'gemini',
  'groq',
  'mistral',
  'openrouter',
  'deepseek',
  'xai',
  'together',
  'perplexity',
  'cohere',
  'fireworks',
  'cerebras',
  'custom',
] as const;
export type CloudProviderId = (typeof CLOUD_PROVIDER_IDS)[number];

export interface CloudProviderMeta {
  id: CloudProviderId;
  /** product name shown in the UI */
  label: string;
  /** company behind it (used in privacy text: "sent to <vendor>") */
  vendor: string;
  /** where the user creates a key (opened in the default browser) */
  keyUrl: string | null;
  /** what keys usually look like (shown as a hint, never used for security) */
  keyHint: string;
  /** can read a PDF directly (used to re-read hard PDFs) */
  pdf: boolean;
}

export const CLOUD_PROVIDERS: Record<CloudProviderId, CloudProviderMeta> = {
  openai: { id: 'openai', label: 'OpenAI', vendor: 'OpenAI', keyUrl: 'https://platform.openai.com/api-keys', keyHint: 'sk-proj-…', pdf: true },
  anthropic: { id: 'anthropic', label: 'Anthropic Claude', vendor: 'Anthropic', keyUrl: 'https://console.anthropic.com/settings/keys', keyHint: 'sk-ant-api03-…', pdf: true },
  gemini: { id: 'gemini', label: 'Google Gemini', vendor: 'Google', keyUrl: 'https://aistudio.google.com/apikey', keyHint: 'AIza… or AQ.…', pdf: true },
  groq: { id: 'groq', label: 'Groq', vendor: 'Groq', keyUrl: 'https://console.groq.com/keys', keyHint: 'gsk_…', pdf: false },
  mistral: { id: 'mistral', label: 'Mistral AI', vendor: 'Mistral AI', keyUrl: 'https://console.mistral.ai/api-keys', keyHint: '32 characters', pdf: false },
  openrouter: { id: 'openrouter', label: 'OpenRouter', vendor: 'OpenRouter', keyUrl: 'https://openrouter.ai/keys', keyHint: 'sk-or-v1-…', pdf: false },
  deepseek: { id: 'deepseek', label: 'DeepSeek', vendor: 'DeepSeek', keyUrl: 'https://platform.deepseek.com/api_keys', keyHint: 'sk-…', pdf: false },
  xai: { id: 'xai', label: 'xAI Grok', vendor: 'xAI', keyUrl: 'https://console.x.ai', keyHint: 'xai-…', pdf: false },
  together: { id: 'together', label: 'Together AI', vendor: 'Together AI', keyUrl: 'https://api.together.ai/settings/api-keys', keyHint: '64 characters', pdf: false },
  perplexity: { id: 'perplexity', label: 'Perplexity', vendor: 'Perplexity', keyUrl: 'https://www.perplexity.ai/settings/api', keyHint: 'pplx-…', pdf: false },
  cohere: { id: 'cohere', label: 'Cohere', vendor: 'Cohere', keyUrl: 'https://dashboard.cohere.com/api-keys', keyHint: '40 characters', pdf: false },
  fireworks: { id: 'fireworks', label: 'Fireworks AI', vendor: 'Fireworks AI', keyUrl: 'https://fireworks.ai/account/api-keys', keyHint: 'fw_…', pdf: false },
  cerebras: { id: 'cerebras', label: 'Cerebras', vendor: 'Cerebras', keyUrl: 'https://cloud.cerebras.ai', keyHint: 'csk-…', pdf: false },
  custom: { id: 'custom', label: 'OpenAI-compatible server', vendor: 'your AI server', keyUrl: null, keyHint: 'any key + base URL', pdf: false },
};

export function providerLabel(id: CloudProviderId | null | undefined): string {
  return id ? CLOUD_PROVIDERS[id]?.label ?? id : 'Online AI';
}

/** Hosts of every "get a key" link (the desktop app only opens allow-listed links). */
export const PROVIDER_KEY_HOSTS = Object.values(CLOUD_PROVIDERS)
  .map((p) => (p.keyUrl ? new URL(p.keyUrl).hostname : null))
  .filter((h): h is string => Boolean(h));
