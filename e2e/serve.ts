/**
 * Starts the ResumeForge core exactly like the desktop app does (SQLite in a temp data
 * folder, token-protected API on 127.0.0.1, UI served from client/dist) — plus a
 * stand-in for Ollama, so the browser test can exercise local-AI features without a GPU.
 *
 * Usage: npx tsx e2e/serve.ts   → prints one JSON line: {"url": "...", "token": "..."}
 */
import http from 'node:http';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import { startCore } from '../server/src/core/start';

const here = path.dirname(fileURLToPath(import.meta.url));
const TOKEN = 'e2e-token-' + Math.random().toString(36).slice(2, 12);

/** Canned, schema-valid answers per task (identified by the task's system prompt). */
function reply(system: string, user: string): unknown {
  if (system.includes('JSON health check')) return { ok: true, echo: (user.match(/"echo": "([^"]+)"/) ?? [])[1] ?? 'resume' };
  if (system.includes('check whether a resume demonstrates')) {
    const terms = JSON.parse(user.match(/Requirements: (\[.*\])/)?.[1] ?? '[]') as Array<{ term: string }>;
    const frags = user.match(/"id":"(f\d+)"/g)?.map((m) => m.slice(6, -1)) ?? [];
    return {
      matches: terms.map((t, i) => ({
        term: t.term,
        status: i % 3 === 0 ? 'strong' : i % 3 === 1 ? 'supporting' : 'none',
        evidence: i % 3 === 2 || !frags.length ? [] : [frags[i % frags.length]],
        note: i % 3 === 2 ? 'No fragment shows this requirement.' : 'This fragment shows related work.',
      })),
    };
  }
  if (system.includes('experienced technical recruiter')) {
    // a line edit for the first weak bullet ("Worked on …" → "Contributed to …"), tied to its numbered line
    const lines = [...user.matchAll(/F(\d+) \[([^\]]*)\] ([^\n]+)/g)].map((m) => ({ ref: `F${m[1]}`, text: m[3] }));
    const weak = lines.find((l) => /^(Worked on|Helped with) /.test(l.text));
    const actions = weak ? [{ ref: weak.ref, problem: 'Starts with a weak phrase.', change: 'Lead with what you did.', rewrite: weak.text.replace(/^(Worked on|Helped with) /, 'Contributed to ') }] : [];
    return {
      actions,
      strengths: ['Projects name the tools used (FastAPI, React, scikit-learn).', 'Internship bullets describe concrete systems you worked on.'],
      weaknesses: ['Several bullets start with weak phrases such as "Worked on" and "Helped with".', 'Results are rarely stated.'],
      suggestions: ['Start each bullet with a strong action verb.', 'Add the dataset size for the resume analyzer project if you have it.', 'Say the model reached 95% accuracy.'],
      missingKeywords: ['Docker', 'Kubernetes', 'Underwater Basket Weaving'],
      questionsForUser: ['How many resumes did the analyzer process?', 'What was your exact role in the e-commerce project?'],
    };
  }
  if (system.includes('professional resume summaries') || user.includes('"conservative"')) {
    return { conservative: 'Software Engineering Intern experienced with Python, React and Node.js.', technical: 'Engineer skilled in Python, React, Node.js and SQL.', targeted: 'Engineer with Python and SQL experience relevant to machine learning roles.' };
  }
  if (user.includes('"rewrites"')) return { rewrites: [] };
  if (system.includes('Improve ONE resume bullet')) return { issues: ['Starts with a weak phrase.'], suggestions: [], needsMetric: true };
  return {};
}

const models = [
  { name: 'qwen3:4b', size: 2_600_000_000 },
  { name: 'qwen2.5:1.5b', size: 986_000_000 },
];
const loaded: Array<{ name: string; size: number; size_vram: number }> = [];
const ollama = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    if (req.url === '/api/version') return send(200, { version: '0.12.6' });
    if (req.url === '/api/tags') return send(200, { models });
    if (req.url === '/api/ps') return send(200, { models: loaded });
    if (req.url === '/api/generate') { loaded.splice(0, loaded.length, ...loaded.filter((m) => m.name !== body.model)); return send(200, { done: true }); }
    if (req.url === '/api/chat') {
      const msgs = body.messages as Array<{ content: string }>;
      if (!loaded.some((m) => m.name === body.model)) loaded.push({ name: String(body.model), size: 1e9, size_vram: 0 });
      return send(200, { model: body.model, message: { role: 'assistant', content: JSON.stringify(reply(msgs[0].content, msgs[1].content)) }, done: true });
    }
    send(404, { error: 'not found' });
  });
});
await new Promise<void>((r) => ollama.listen(0, '127.0.0.1', () => r()));
const ollamaUrl = `http://127.0.0.1:${(ollama.address() as AddressInfo).port}`;

// ---- a stand-in for Google Gemini (Online mode) ------------------------------------------
export const GEMINI_KEY = 'AIzaE2eTestKey_0123456789abcdefghij';
const gemini = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers['x-goog-api-key'] !== GEMINI_KEY) return send(400, { error: { code: 400, message: 'API key not valid. Please pass a valid API key.', status: 'INVALID_ARGUMENT' } });
    if (req.method === 'GET' && req.url?.startsWith('/v1beta/models')) return send(200, { models: ['gemini-3.5-flash-lite', 'gemini-3.8-flash'].map((m) => ({ name: `models/${m}`, supportedGenerationMethods: ['generateContent'] })) });
    if (req.method === 'POST' && /:generateContent$/.test(req.url ?? '')) {
      const body = JSON.parse(raw) as { systemInstruction: { parts: Array<{ text: string }> }; contents: Array<{ parts: Array<{ text?: string }> }> };
      const system = body.systemInstruction.parts[0].text;
      const user = body.contents[0].parts.map((p) => p.text ?? '').join('\n');
      return send(200, { candidates: [{ content: { role: 'model', parts: [{ text: JSON.stringify(reply(system, user)) }] }, finishReason: 'STOP' }] });
    }
    send(404, { error: { code: 404, message: 'not found' } });
  });
});
await new Promise<void>((r) => gemini.listen(0, '127.0.0.1', () => r()));
const geminiBaseUrl = `http://127.0.0.1:${(gemini.address() as AddressInfo).port}`;

// ---- stand-ins for OpenAI (Chat Completions) and Anthropic (Messages) -------------------------
export const OPENAI_KEY = 'sk-proj-e2eTestKey' + 'T3BlbkFJ' + 'abcdefghijklmnopqrstuvwx';
export const ANTHROPIC_KEY = 'sk-ant-api03-e2eTestKey_0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789abcdefghijAA';
const openai = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers.authorization !== `Bearer ${OPENAI_KEY}`) return send(401, { error: { message: 'Incorrect API key provided.', type: 'invalid_request_error', code: 'invalid_api_key' } });
    if (req.method === 'GET' && req.url === '/models') return send(200, { object: 'list', data: ['gpt-6-luna', 'gpt-6.1-sol', 'text-embedding-3-small', 'whisper-1'].map((id) => ({ id, object: 'model', owned_by: 'openai' })) });
    if (req.method === 'POST' && req.url === '/chat/completions') {
      const body = JSON.parse(raw) as { messages: Array<{ content: string }> };
      return send(200, { choices: [{ index: 0, message: { role: 'assistant', content: JSON.stringify(reply(body.messages[0].content, String(body.messages[1].content))) }, finish_reason: 'stop' }] });
    }
    send(404, { error: { message: 'not found' } });
  });
});
await new Promise<void>((r) => openai.listen(0, '127.0.0.1', () => r()));
const anthropic = http.createServer((req, res) => {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (code: number, body: unknown) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.headers['x-api-key'] !== ANTHROPIC_KEY) return send(401, { type: 'error', error: { type: 'authentication_error', message: 'invalid x-api-key' } });
    if (req.method === 'GET' && req.url?.startsWith('/v1/models')) return send(200, { data: ['claude-haiku-5-5', 'claude-sonnet-5-5'].map((id) => ({ type: 'model', id, display_name: id })), has_more: false });
    if (req.method === 'POST' && req.url === '/v1/messages') {
      const body = JSON.parse(raw) as { system: string; messages: Array<{ content: Array<{ type: string; text?: string }> }> };
      const user = body.messages[0].content.map((c) => c.text ?? '').join('\n');
      return send(200, { type: 'message', role: 'assistant', content: [{ type: 'text', text: JSON.stringify(reply(body.system, user)) }], stop_reason: 'end_turn' });
    }
    send(404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
  });
});
await new Promise<void>((r) => anthropic.listen(0, '127.0.0.1', () => r()));
const providerBaseUrls = {
  gemini: geminiBaseUrl,
  openai: `http://127.0.0.1:${(openai.address() as AddressInfo).port}`,
  anthropic: `http://127.0.0.1:${(anthropic.address() as AddressInfo).port}`,
};

const web = process.argv.includes('--web');
const ACCESS_CODE = 'e2e-access-code';
const core = await startCore({
  port: 0,
  dataDir: mkdtempSync(path.join(os.tmpdir(), 'rf-e2e-')),
  token: TOKEN,
  shell: web ? 'web' : 'test',
  edition: web ? 'web' : 'desktop',
  accessCode: web ? ACCESS_CODE : null,
  publicHosts: [],
  host: '127.0.0.1',
  nodeEnv: 'production',
  ollamaUrl,
  providerBaseUrls,
  geminiApiKey: null,
  // the desktop app signs in to a local account first
  accounts: !web,
  allowedOrigins: [],
  staticDir: path.resolve(here, '..', 'client', 'dist'),
  // what the Electron preload provides in the desktop app (the web edition signs in instead)
  bridgeScript: web ? undefined : `window.resumeforge = { apiBase: '', token: ${JSON.stringify(TOKEN)}, platform: 'web', version: 'e2e', desktop: false, titleBarOverlay: ${process.env.RF_E2E_OVERLAY === '1'} };`,
});
console.log(JSON.stringify({ url: core.url, token: TOKEN, ollamaUrl, geminiKey: GEMINI_KEY, openaiKey: OPENAI_KEY, anthropicKey: ANTHROPIC_KEY, accessCode: web ? ACCESS_CODE : null }));

const stop = async () => { await core.close(); ollama.close(); gemini.close(); openai.close(); anthropic.close(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
