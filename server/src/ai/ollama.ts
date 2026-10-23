import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { AIError } from '../lib/errors';
import { defaultRunner, type CommandRunner } from './hardware';

/**
 * Minimal client for the local Ollama HTTP API (http://127.0.0.1:11434).
 * This is the ONLY place in the app that sends prompts anywhere — and it only
 * ever talks to Ollama on this computer (see assertLoopbackUrl in config).
 */

export interface ChatRequest {
  model: string;
  system: string;
  user: string;
  /** JSON schema for constrained decoding */
  format?: Record<string, unknown> | 'json';
  temperature: number;
  numPredict: number;
  numCtx: number;
  keepAlive: string;
  timeoutMs: number;
}

export interface PsModel {
  name: string;
  size: number;
  sizeVram: number;
}

export interface PullProgress {
  status: string;
  completed?: number;
  total?: number;
}

/** Ollama error text → typed local-AI error. */
export function classifyOllamaError(status: number, text: string): AIError {
  const t = text.toLowerCase();
  if (status === 404 || /model .*not found|pull the model|no such model/.test(t)) return new AIError('model_missing', 'The AI model is not installed in Ollama.');
  if (/more system memory|out of memory|insufficient memory|cudamalloc|cuda error.*memory|not enough memory|requires more/.test(t)) return new AIError('insufficient_memory', 'Not enough memory to load the model.');
  if (/failed to load|error loading model|llama runner|unable to load|model requires|exit status/.test(t)) return new AIError('load_failed', 'The model could not be loaded.');
  return new AIError('unavailable', `Ollama error (${status}).`);
}

export class OllamaClient {
  constructor(readonly baseUrl: string) {}

  private url(p: string) {
    return `${this.baseUrl.replace(/\/$/, '')}${p}`;
  }

  private async request<T>(p: string, init: { method?: string; body?: unknown; timeoutMs: number; signal?: AbortSignal }): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new Error('timeout')), init.timeoutMs);
    const onAbort = () => ctrl.abort(new Error('cancelled'));
    init.signal?.addEventListener('abort', onAbort);
    let res: Response;
    try {
      res = await fetch(this.url(p), {
        method: init.method ?? (init.body ? 'POST' : 'GET'),
        headers: init.body ? { 'content-type': 'application/json' } : undefined,
        body: init.body ? JSON.stringify(init.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (err) {
      if (ctrl.signal.aborted && String(ctrl.signal.reason).includes('timeout')) throw new AIError('timeout', 'The local AI timed out.');
      throw new AIError('not_running', 'Ollama is not running.');
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onAbort);
    }
    if (!res.ok) throw classifyOllamaError(res.status, await res.text().catch(() => ''));
    return (await res.json()) as T;
  }

  async version(timeoutMs = 2500): Promise<string> {
    return (await this.request<{ version: string }>('/api/version', { timeoutMs })).version;
  }

  async tags(): Promise<Array<{ name: string; size: number; details?: { parameter_size?: string; quantization_level?: string; family?: string } }>> {
    return (await this.request<{ models?: Array<{ name: string; size: number; details?: Record<string, string> }> }>('/api/tags', { timeoutMs: 4000 })).models ?? [];
  }

  async ps(): Promise<PsModel[]> {
    const r = await this.request<{ models?: Array<{ name: string; size: number; size_vram?: number }> }>('/api/ps', { timeoutMs: 3000 });
    return (r.models ?? []).map((m) => ({ name: m.name, size: m.size, sizeVram: m.size_vram ?? 0 }));
  }

  async chat(req: ChatRequest): Promise<string> {
    const body: Record<string, unknown> = {
      model: req.model,
      stream: false,
      format: req.format ?? 'json',
      keep_alive: req.keepAlive,
      options: { temperature: req.temperature, num_predict: req.numPredict, num_ctx: req.numCtx },
      messages: [
        { role: 'system', content: req.system },
        { role: 'user', content: req.user },
      ],
    };
    // Qwen3 can "think" before answering; ResumeForge needs the JSON answer only.
    if (/^qwen3/i.test(req.model)) body.think = false;
    const data = await this.request<{ message?: { content?: string }; error?: string }>('/api/chat', { body, timeoutMs: req.timeoutMs });
    if (data.error) throw classifyOllamaError(500, data.error);
    if (!data.message?.content) throw new AIError('malformed_output', 'Empty response from the local AI.');
    return data.message.content;
  }

  /** Unloads a model from memory (keep_alive 0) so two models are never resident at once. */
  async unload(model: string): Promise<void> {
    try {
      await this.request('/api/generate', { body: { model, keep_alive: 0, stream: false }, timeoutMs: 10_000 });
    } catch {
      /* not loaded / already gone */
    }
  }

  /** Streams a model download. Requires internet — only ever started by the user. */
  async pull(model: string, onProgress: (p: PullProgress) => void, signal: AbortSignal): Promise<void> {
    let res: Response;
    try {
      res = await fetch(this.url('/api/pull'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, stream: true }), signal });
    } catch (err) {
      if (signal.aborted) throw new Error('Download cancelled.');
      throw new AIError('not_running', 'Ollama is not running.');
    }
    if (!res.ok || !res.body) throw classifyOllamaError(res.status, await res.text().catch(() => ''));
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        const msg = JSON.parse(line) as PullProgress & { error?: string };
        if (msg.error) throw new Error(/connect|network|dial|lookup|i\/o timeout/i.test(msg.error) ? 'No internet connection. Model downloads need internet once; everything else works offline.' : msg.error);
        onProgress(msg);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Ollama installation (Windows-first)
// ---------------------------------------------------------------------------

/** Typical install locations of the official Windows installer, plus PATH lookup. */
export async function findOllamaExecutable(run: CommandRunner = defaultRunner): Promise<string | null> {
  const candidates: string[] = [];
  if (process.platform === 'win32') {
    if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, 'Programs', 'Ollama', 'ollama.exe'));
    if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, 'Ollama', 'ollama.exe'));
  } else {
    candidates.push('/usr/local/bin/ollama', '/usr/bin/ollama', '/opt/homebrew/bin/ollama', '/Applications/Ollama.app/Contents/Resources/ollama');
  }
  for (const c of candidates) if (existsSync(c)) return c;
  try {
    const out = await run(process.platform === 'win32' ? 'where' : 'which', ['ollama'], 3000);
    const first = out.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
    return first || null;
  } catch {
    return null;
  }
}

/** Starts `ollama serve` in the background (only if the user's Ollama is installed but not running). */
export async function startOllama(executable: string, client: OllamaClient, waitMs = 20_000): Promise<boolean> {
  const child = spawn(executable, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => undefined);
  child.unref();
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    try {
      await client.version(1500);
      return true;
    } catch {
      await new Promise((r) => setTimeout(r, 500));
    }
  }
  return false;
}
