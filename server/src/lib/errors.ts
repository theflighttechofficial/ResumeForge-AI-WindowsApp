/** Errors that are safe to show to users. Anything else becomes a generic 500. */
export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const badRequest = (message: string, details?: unknown) => new AppError(400, 'bad_request', message, details);
export const unauthorized = (message = 'Please sign in to continue.') => new AppError(401, 'unauthorized', message);
export const forbidden = (message = 'You do not have access to this resource.') => new AppError(403, 'forbidden', message);
export const notFound = (what = 'Resource') => new AppError(404, 'not_found', `${what} not found.`);
export const conflict = (message: string) => new AppError(409, 'conflict', message);
export const tooLarge = (message: string) => new AppError(413, 'payload_too_large', message);
export const unsupported = (message: string) => new AppError(415, 'unsupported_media_type', message);
export const unprocessable = (message: string, details?: unknown) => new AppError(422, 'unprocessable', message, details);
export const tooManyRequests = (message: string) => new AppError(429, 'rate_limited', message);

export type AIErrorKind =
  | 'not_installed' // Ollama is not installed
  | 'not_running' // Ollama is installed but not answering
  | 'model_missing' // the model is not downloaded
  | 'load_failed' // the model could not be loaded
  | 'insufficient_memory' // not enough RAM / VRAM for the model
  | 'timeout'
  | 'malformed_output'
  | 'unavailable'
  | 'online_not_configured' // Online mode without an API key
  | 'online_auth' // the provider rejected the key
  | 'online_quota' // rate limit / quota / no credit
  | 'online_unreachable' // no internet / provider down
  | 'online_blocked'; // the provider declined the content

export class AIError extends AppError {
  constructor(public readonly kind: AIErrorKind, message: string) {
    super(kind === 'malformed_output' || kind === 'timeout' ? 502 : 503, `ai_${kind}`, message);
    this.name = 'AIError';
  }
}

/** User-facing text. Local AI never falls back to the cloud; Online mode is the user's explicit choice. */
export function userMessageForAI(kind: AIErrorKind, provider = 'the online AI provider'): string {
  switch (kind) {
    case 'online_not_configured': return 'Online mode needs an API key. Add one in Settings → AI, or switch back to Local AI.';
    case 'online_auth': return `${provider} rejected the API key. Check it in Settings → AI.`;
    case 'online_quota': return `Your ${provider} quota, credit or rate limit was reached. Try again in a minute, or switch to Local AI.`;
    case 'online_unreachable': return `Could not reach ${provider} — check your internet connection. Local AI and all offline features still work.`;
    case 'online_blocked': return `${provider} declined to process this text. Try again, or use Local AI.`;
    case 'not_installed': return 'Local AI unavailable: Ollama is not installed. Open Settings → AI to set it up.';
    case 'not_running': return 'Local AI unavailable. Please start Ollama or check your local model installation.';
    case 'model_missing': return 'The selected AI model is not available. Pick another model in Settings → AI.';
    case 'load_failed': return 'The local AI model could not be loaded. Check Settings → AI, or restart Ollama.';
    case 'insufficient_memory': return 'Your computer does not have enough free memory for the local AI model right now. Close other apps or use Lightweight mode.';
    case 'timeout': return 'The AI took too long to respond. Try again, or pick a faster model in Settings → AI.';
    case 'malformed_output': return 'The AI returned an invalid response twice. Please try again.';
    default: return 'AI unavailable. Check Settings → AI.';
  }
}
