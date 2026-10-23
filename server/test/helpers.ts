import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { AIService, initAI, setAIServiceForTests } from '../src/ai/aiService';
import type { CommandRunner } from '../src/ai/hardware';
import { resetHardwareCacheForTests } from '../src/ai/hardware';
import { OllamaClient } from '../src/ai/ollama';
import { createApp } from '../src/app';
import { resetConfigForTests } from '../src/config/env';
import { closeStorage, getRepo, initStorage } from '../src/core/storage';

export const TEST_TOKEN = 'test-token-0123456789';
export const auth = () => ({ 'X-RF-Token': TEST_TOKEN });

/** No nvidia-smi, no PowerShell, no Ollama binary: a plain CPU-only machine. */
export const cpuOnlyRunner: CommandRunner = async () => {
  throw new Error('not available');
};

/** Fresh in-memory database + app. AI points at `ollamaUrl` (default: a closed port = Ollama not running). */
export async function setupTestCore(opts: { ollamaUrl?: string; runner?: CommandRunner; providerBaseUrls?: Record<string, string>; edition?: 'desktop' | 'web'; geminiApiKey?: string | null } = {}) {
  closeStorage();
  resetHardwareCacheForTests();
  resetConfigForTests({ token: TEST_TOKEN, ollamaUrl: opts.ollamaUrl ?? 'http://127.0.0.1:9', providerBaseUrls: opts.providerBaseUrls ?? {}, edition: opts.edition ?? 'desktop', geminiApiKey: opts.geminiApiKey ?? null, dataDir: `/tmp/resumeforge-test-${process.pid}-${Math.random().toString(36).slice(2)}` });
  await initStorage({ inMemory: true });
  const service = initAI(() => getRepo(), opts.runner ?? cpuOnlyRunner);
  return { app: createApp(), service, repo: getRepo() };
}

export function useAIService(s: AIService | null) {
  setAIServiceForTests(s);
}

export interface MockOllama {
  url: string;
  state: {
    up: boolean;
    version: string;
    models: Array<{ name: string; size: number }>;
    loaded: Array<{ name: string; size: number; size_vram: number }>;
    /** reply for /api/chat; throw to return an HTTP 500 with the message */
    reply: (body: Record<string, unknown>) => unknown;
    chats: Array<Record<string, unknown>>;
    unloaded: string[];
    pulls: string[];
  };
  close(): Promise<void>;
}

/** A small stand-in for the Ollama HTTP API (version, tags, ps, chat, generate/unload, pull). */
export async function startMockOllama(): Promise<MockOllama> {
  const state: MockOllama['state'] = {
    up: true,
    version: '0.12.3',
    models: [{ name: 'qwen3:4b', size: 2_600_000_000 }, { name: 'qwen2.5:1.5b', size: 986_000_000 }],
    loaded: [],
    reply: () => ({}),
    chats: [],
    unloaded: [],
    pulls: [],
  };
  const server = http.createServer((req, res) => {
    if (!state.up) { res.destroy(); return; }
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      if (req.url === '/api/version') return send(200, { version: state.version });
      if (req.url === '/api/tags') return send(200, { models: state.models });
      if (req.url === '/api/ps') return send(200, { models: state.loaded });
      if (req.url === '/api/generate' && body.keep_alive === 0) {
        state.unloaded.push(String(body.model));
        state.loaded = state.loaded.filter((m) => m.name !== body.model);
        return send(200, { done: true });
      }
      if (req.url === '/api/pull') {
        state.pulls.push(String(body.model));
        res.writeHead(200, { 'content-type': 'application/x-ndjson' });
        res.write(JSON.stringify({ status: 'pulling manifest' }) + '\n');
        res.write(JSON.stringify({ status: 'downloading', total: 1000, completed: 500 }) + '\n');
        res.write(JSON.stringify({ status: 'verifying sha256 digest' }) + '\n');
        res.end(JSON.stringify({ status: 'success' }) + '\n');
        state.models.push({ name: String(body.model), size: 1000 });
        return;
      }
      if (req.url === '/api/chat') {
        state.chats.push(body);
        if (!state.models.some((m) => m.name === body.model)) return send(404, { error: `model "${body.model}" not found, try pulling it first` });
        try {
          const out = state.reply(body);
          if (!state.loaded.some((m) => m.name === body.model)) state.loaded.push({ name: String(body.model), size: 3e9, size_vram: 3e9 });
          return send(200, { model: body.model, message: { role: 'assistant', content: typeof out === 'string' ? out : JSON.stringify(out) }, done: true });
        } catch (err) {
          return send(500, { error: (err as Error).message });
        }
      }
      send(404, { error: 'not found' });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { url, state, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}

export { OllamaClient };

export type MockProvider = 'openai' | 'anthropic' | 'gemini' | 'groq' | 'mistral' | 'openrouter' | 'deepseek' | 'xai' | 'together' | 'perplexity' | 'cohere' | 'fireworks' | 'cerebras' | 'custom';

export const MOCK_KEYS = {
  openai: ['sk', 'mock', 'admin', 'testT3BlbkFJtestfakekey12345'].join('-'),
  anthropic: ['sk', 'ant', `api03-${'a'.repeat(93)}AA`].join('-'),
  gemini: ['AIza', 'MockTestKeyForVitest0123456789'].join(''),
  groq: ['gsk', 'A1'.repeat(26)].join('_'),
  mistral: ['mock', 'mistral', '0123456789', 'testkey1234'].join(''),
  openrouter: ['sk', 'or', 'v1', 'ab12'.repeat(16)].join('-'),
  deepseek: ['sk', '0a1b2c3d'.repeat(4)].join('-'),
  xai: ['xai', 'Ab1_'.repeat(20)].join('-'),
  together: 'f'.repeat(64),
  perplexity: ['pplx', 'Ab12'.repeat(12)].join('-'),
  cohere: 'Co'.repeat(20),
  fireworks: ['fw', 'TestFireworksKey0123'].join('_'),
  cerebras: ['csk', 'TestCerebrasKey0123'].join('-'),
  custom: 'local-server-key-123',
} satisfies Record<MockProvider, string>;

export interface MockCloud {
  url: string;
  /** base URLs to pass as providerBaseUrls */
  bases: Record<string, string>;
  state: {
    keys: Record<MockProvider, string>;
    models: Partial<Record<MockProvider, string[]>>;
    /** answer for a generation request; throw {status, body} to fail */
    reply: (body: Record<string, unknown>, model: string, provider: MockProvider) => unknown;
    requests: Array<{ provider: MockProvider; path: string; model: string; body: Record<string, unknown>; key: string | undefined }>;
    /** every request (including model lists and probes) */
    hits: Array<{ provider: MockProvider; path: string; key: string | undefined }>;
    /** answer model-list / key checks with this HTTP status (e.g. 429 = rate limited, 402 = no credit) */
    listStatus: Partial<Record<MockProvider, number>>;
  };
  close(): Promise<void>;
}

const DEFAULT_MODELS: Partial<Record<MockProvider, string[]>> = {
  gemini: ['gemini-3.5-flash-lite', 'gemini-3.8-flash', 'gemini-3.8-flash-tts'],
  openai: ['gpt-6-luna', 'gpt-6', 'text-embedding-3-small', 'whisper-1'],
  anthropic: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
  groq: ['openai/gpt-oss-20b', 'whisper-large-v3'],
  mistral: ['mistral-small-latest', 'mistral-embed'],
  openrouter: ['openai/gpt-oss-20b', 'anthropic/claude-haiku-5-5'],
  deepseek: ['deepseek-flash', 'deepseek-v4-pro'],
  xai: ['grok-4.3'],
  together: ['openai/gpt-oss-120b'],
  perplexity: ['perplexity/sonar'],
  cohere: ['command-r7b-12-2024', 'embed-v4.0'],
  fireworks: ['accounts/fireworks/models/gpt-oss-120b'],
  cerebras: ['gpt-oss-120b'],
  custom: ['local-model'],
};

/** One stand-in for every online provider API, each under /<provider>/… */
export async function startMockCloud(): Promise<MockCloud> {
  const state: MockCloud['state'] = { keys: { ...MOCK_KEYS }, models: { ...DEFAULT_MODELS }, reply: () => ({}), requests: [], hits: [], listStatus: {} };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
      const m = (req.url ?? '').match(/^\/([a-z]+)(\/.*)$/);
      if (!m) return send(404, { error: { message: 'not found' } });
      const provider = m[1] as MockProvider;
      const rest = m[2];
      const auth = String(req.headers.authorization ?? '');
      const key = provider === 'gemini' ? (req.headers['x-goog-api-key'] as string | undefined) ?? (auth.startsWith('Bearer ') ? auth.slice(7) : undefined)
        : provider === 'anthropic' ? (req.headers['x-api-key'] as string | undefined)
        : auth.startsWith('Bearer ') ? auth.slice(7) : undefined;
      state.hits.push({ provider, path: rest, key });
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const models = state.models[provider] ?? [];
      if (key !== state.keys[provider]) {
        if (provider === 'gemini') return send(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
        if (provider === 'anthropic') return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
        return send(401, { error: { message: 'Incorrect API key provided.', type: 'invalid_request_error' } });
      }
      const isList = /\/(models|key|api-key)(\?|$)/.test(rest) && req.method === 'GET';
      if (isList && state.listStatus[provider]) return send(state.listStatus[provider]!, { error: { message: state.listStatus[provider] === 402 ? 'Insufficient credits' : 'Rate limit exceeded' } });
      const answer = (model: string, wrap: (text: string) => unknown) => {
        state.requests.push({ provider, path: rest, model, body, key });
        try {
          const out = state.reply(body, model, provider);
          return send(200, wrap(typeof out === 'string' ? out : JSON.stringify(out)));
        } catch (e) {
          const err = e as { status?: number; body?: unknown };
          return send(err.status ?? 500, err.body ?? { error: { message: 'internal' } });
        }
      };
      if (provider === 'gemini') {
        if (req.method === 'GET' && rest.startsWith('/v1beta/models')) return send(200, { models: models.map((x) => ({ name: `models/${x}`, supportedGenerationMethods: ['generateContent'] })) });
        const g = rest.match(/^\/v1beta\/models\/([^:]+):generateContent$/);
        if (g) return answer(decodeURIComponent(g[1]), (text) => ({ candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }] }));
      } else if (provider === 'anthropic') {
        if (req.method === 'GET' && rest.startsWith('/v1/models')) return send(200, { data: models.map((id) => ({ id, type: 'model', display_name: id })), has_more: false });
        if (rest === '/v1/messages') return answer(String(body.model), (text) => ({ content: [{ type: 'text', text }], stop_reason: 'end_turn' }));
      } else if (provider === 'perplexity') {
        if (rest === '/v1/models') return send(200, { data: models.map((id) => ({ id })) });
        if (rest === '/v1/responses') return answer(String(body.model), (text) => ({ output: [{ type: 'message', content: [{ type: 'output_text', text }] }] }));
      } else {
        if (rest === '/v1/key' || rest === '/v1/api-key') return send(200, { data: { label: 'test' } });
        if (rest.startsWith('/v1/models')) return send(200, provider === 'cohere' ? { models: models.map((name) => ({ name, endpoints: name.startsWith('embed') ? ['embed'] : ['chat'] })) } : { object: 'list', data: models.map((id) => ({ id })) });
        if (rest === '/v1/chat/completions') return answer(String(body.model), (text) => ({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }] }));
      }
      send(404, { error: { code: 404, message: 'not found', status: 'NOT_FOUND' } });
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const bases: Record<string, string> = {};
  for (const p of Object.keys(MOCK_KEYS)) bases[p] = p === 'gemini' || p === 'anthropic' || p === 'perplexity' ? `${url}/${p}` : `${url}/${p}/v1`;
  delete bases.custom;
  return { url, bases, state, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(() => r()); }) };
}
