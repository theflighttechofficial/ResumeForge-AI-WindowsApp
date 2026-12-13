import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import PDFDocument from 'pdfkit';
import { DEFAULT_AI_SETTINGS, DEMO_RESUME, type CloudProviderId } from '@resumeforge/shared';
import { ai } from '../src/ai/aiService';
import { toGeminiSchema } from '../src/ai/gemini';
import { detectCandidates } from '../src/ai/providers/registry';
import { z } from 'zod';
import { healthCheckTask } from '../src/ai/tasks';
import type { AITask } from '../src/ai/types';
import { asData } from '../src/ai/runTask';
import { redactContactDetails } from '../src/ai/redact';
import { getDatabase } from '../src/core/storage';
import { parseUpload } from '../src/parsing';
import { auth, MOCK_KEYS, setupTestCore, startMockCloud, startMockOllama, type MockCloud, type MockOllama, type MockProvider } from './helpers';

const H = auth();
let cloud: MockCloud | null = null;
let oll: MockOllama | null = null;
afterEach(async () => {
  await cloud?.close();
  await oll?.close();
  cloud = null;
  oll = null;
});

async function core(extra: Parameters<typeof setupTestCore>[0] = {}) {
  cloud = await startMockCloud();
  return setupTestCore({ providerBaseUrls: cloud.bases, ...extra });
}

/** Online mode on, with one provider's key saved and active. */
async function onlineCore(provider: MockProvider = 'gemini', extra: Parameters<typeof setupTestCore>[0] = {}) {
  const c = await core(extra);
  const k = await request(c.app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS[provider] });
  expect(k.body.ok).toBe(true);
  const s = await request(c.app).put('/api/ai/settings').set(H).send({ provider: 'cloud', onlineConsent: true });
  expect(s.status).toBe(200);
  return c;
}

const tinyPdf = () =>
  new Promise<Buffer>((resolve) => {
    const d = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    d.on('data', (c: Buffer) => chunks.push(c));
    d.on('end', () => resolve(Buffer.concat(chunks)));
    d.fontSize(20).text('Meera Iyer');
    d.fontSize(10).text('meera.iyer@example.com · +91 90000 11111');
    d.moveDown().text('Things I have done');
    d.text('Data Analyst Intern at Orbit Retail, Jun 2024 to Aug 2024 where I built dashboards in Tableau for weekly sales and cleaned data with Python.');
    d.moveDown().text('Where I studied');
    d.text('Anna University, B.E. Computer Science, 2021 to 2025');
    d.end();
  });

/** A PDF the rules parse fully but with two open questions: which header part is the title, and what "STUDIES" is. */
const ambiguousPdf = () =>
  new Promise<Buffer>((resolve) => {
    const d = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks: Buffer[] = [];
    d.on('data', (c: Buffer) => chunks.push(c));
    d.on('end', () => resolve(Buffer.concat(chunks)));
    d.font('Helvetica-Bold').fontSize(20).text('Meera Iyer');
    d.font('Helvetica').fontSize(10).text('meera.iyer@example.com | +91 90000 11111');
    d.moveDown().font('Helvetica-Bold').fontSize(12).text('EXPERIENCE');
    d.font('Helvetica-Bold').fontSize(10).text('Data Platform | Orbit Retail | Jun 2024 – Aug 2024');
    d.font('Helvetica').text('• Built dashboards in Tableau for weekly sales across 40 stores.');
    d.text('• Cleaned order data with Python and SQL for the finance team.');
    d.moveDown().font('Helvetica-Bold').fontSize(12).text('STUDIES');
    d.font('Helvetica-Bold').fontSize(10).text('Anna University | B.E. Computer Science | 2021 – 2025');
    d.moveDown().font('Helvetica-Bold').fontSize(12).text('SKILLS');
    d.font('Helvetica').fontSize(10).text('Python, SQL, Tableau, Excel');
    d.end();
  });

/** A task whose answer repeats contact details, to check redaction and restoring. */
const ContactEcho = z.object({ personal: z.object({ name: z.string().default(''), email: z.string().default(''), phone: z.string().default(''), linkedin: z.string().default('') }) });
const contactEchoTask: AITask<{ text: string }, z.infer<typeof ContactEcho>> = {
  name: 'contactEcho',
  system: 'Return the contact details as JSON.',
  buildUser: ({ text }) => asData('resume_text', text),
  schema: ContactEcho,
  temperature: 0,
  maxTokens: 200,
};

describe('API keys from any provider', () => {
  it('recognises providers from the key format', () => {
    const one = (k: string) => detectCandidates(k).candidates[0];
    expect(one(MOCK_KEYS.openai)).toBe('openai');
    expect(one(MOCK_KEYS.anthropic)).toBe('anthropic');
    expect(one(MOCK_KEYS.gemini)).toBe('gemini');
    expect(one('AQ.Ab8RN6Jabc')).toBe('gemini');
    expect(one(MOCK_KEYS.groq)).toBe('groq');
    expect(one(MOCK_KEYS.openrouter)).toBe('openrouter');
    expect(one(MOCK_KEYS.deepseek)).toBe('deepseek');
    expect(one(MOCK_KEYS.xai)).toBe('xai');
    expect(one(MOCK_KEYS.perplexity)).toBe('perplexity');
    expect(one(MOCK_KEYS.fireworks)).toBe('fireworks');
    expect(one(MOCK_KEYS.cerebras)).toBe('cerebras');
    // no prefix: confirmed by asking the providers that issue such keys
    expect(detectCandidates(MOCK_KEYS.mistral)).toMatchObject({ candidates: ['mistral', 'cohere', 'together'], byPrefix: false });
    expect(detectCandidates(MOCK_KEYS.together).candidates[0]).toBe('together');
    expect(detectCandidates(MOCK_KEYS.cohere).candidates[0]).toBe('cohere');
  });

  it.each(['openai', 'anthropic', 'gemini', 'groq', 'mistral', 'openrouter', 'deepseek', 'xai', 'together', 'perplexity', 'cohere', 'fireworks', 'cerebras'] as const)(
    'verifies, identifies and stores a %s key (encrypted, never returned)',
    async (provider) => {
      const { app } = await core();
      const r = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS[provider] });
      expect(r.body.ok).toBe(true);
      expect(r.body.connection.provider).toBe(provider);
      expect(JSON.stringify(r.body)).not.toContain(MOCK_KEYS[provider]);
      expect(r.body.connection.keyHint).toBe(`…${MOCK_KEYS[provider].slice(-4)}`);
      // only chat models; embeddings / speech / tts are dropped
      expect(r.body.connection.models.some((m: string) => /embed|whisper|tts/.test(m))).toBe(false);
      expect(r.body.connection.defaultModel).toBe(cloud!.state.models[provider]![0]);
      expect(r.body.ai.online).toMatchObject({ configured: true, provider, encryption: 'file' });
      const raw = getDatabase().get<{ value: string }>('SELECT value FROM settings WHERE key = ?', [`secret:cloud:${provider}`])?.value ?? '';
      expect(raw).toMatch(/v1:/);
      expect(raw).not.toContain(MOCK_KEYS[provider]);
      // a key with a known prefix is never sent to any other provider
      const providersContacted = new Set(cloud!.state.hits.map((h) => h.provider));
      if (r.body.detectedBy === 'prefix') expect([...providersContacted]).toEqual([provider]);
    },
  );

  it('keys without a prefix are tried one provider at a time, stopping at the first that accepts', async () => {
    const { app } = await core();
    const r = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.cohere });
    expect(r.body).toMatchObject({ ok: true, detectedBy: 'probe', connection: { provider: 'cohere' } });
    expect([...new Set(cloud!.state.hits.map((h) => h.provider))]).toEqual(['cohere']);
    const m = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.mistral });
    expect(m.body.connection.provider).toBe('mistral');
    // the second key did not replace the first as the active provider
    expect(m.body.ai.online.provider).toBe('cohere');
    expect(m.body.ai.online.connections.map((c: { provider: string }) => c.provider)).toEqual(['mistral', 'cohere']);
  });

  it('explains rejected keys and refuses malformed input', async () => {
    const { app } = await core();
    const bad = await request(app).post('/api/ai/keys').set(H).send({ apiKey: `sk-ant-api03-${'b'.repeat(93)}AA` });
    expect(bad.body).toMatchObject({ ok: false, tried: ['Anthropic Claude'] });
    expect(bad.body.error).toMatch(/rejected this key/);
    const unknown = await request(app).post('/api/ai/keys').set(H).send({ apiKey: 'Zz'.repeat(20) });
    expect(unknown.body.ok).toBe(false);
    expect(unknown.body.error).toMatch(/No provider accepted/);
    expect((await request(app).post('/api/ai/keys').set(H).send({ apiKey: 'has spaces in it' })).status).toBe(400);
    expect((await request(app).get('/api/ai/status').set(H)).body.ai.online.configured).toBe(false);
  });

  it('a valid key with no credit is still identified, with a note', async () => {
    const { app } = await core();
    cloud!.state.listStatus.openrouter = 402;
    const r = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.openrouter });
    expect(r.body).toMatchObject({ ok: true, connection: { provider: 'openrouter', defaultModel: 'openai/gpt-oss-20b' } });
    expect(r.body.connection.note).toMatch(/no credit or a rate limit/);
  });

  it('supports your own OpenAI-compatible server (https, or http on this computer only)', async () => {
    const { app } = await core();
    const ok = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.custom, baseUrl: `${cloud!.url}/custom/v1` });
    expect(ok.body).toMatchObject({ ok: true, connection: { provider: 'custom', models: ['local-model'], defaultModel: 'local-model' } });
    expect(ok.body.connection.label).toMatch(/OpenAI-compatible server \(127\.0\.0\.1/);
    const remoteHttp = await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.custom, baseUrl: 'http://example.com/v1' });
    expect(remoteHttp.body.ok).toBe(false);
    expect(remoteHttp.body.error).toMatch(/https/);
  });

  it('removes keys and switches to another saved provider', async () => {
    const { app } = await onlineCore('openai');
    await request(app).post('/api/ai/keys').set(H).send({ apiKey: MOCK_KEYS.anthropic });
    expect((await request(app).put('/api/ai/settings').set(H).send({ cloudProvider: 'anthropic' })).body.ai.online).toMatchObject({ provider: 'anthropic', model: 'claude-haiku-5-5' });
    const set = await request(app).put('/api/ai/settings').set(H).send({ cloudProvider: 'openai', cloudModel: 'gpt-6' });
    expect(set.body.ai.online).toMatchObject({ provider: 'openai', model: 'gpt-6' });
    // the model belongs to the provider: switching resets it to the provider's default
    expect((await request(app).put('/api/ai/settings').set(H).send({ cloudProvider: 'anthropic' })).body.ai.online.model).toBe('claude-haiku-5-5');
    const del = await request(app).delete('/api/ai/keys/anthropic').set(H);
    expect(del.body.ai.online).toMatchObject({ provider: 'openai', model: 'gpt-6-luna' });
    expect((await request(app).put('/api/ai/settings').set(H).send({ cloudProvider: 'groq' })).status).toBe(400);
  });

  it('migrates a Gemini key and settings saved by an earlier version', async () => {
    const { app, repo } = await core();
    const { secretCipher } = await import('../src/core/secrets');
    const { dataPaths } = await import('../src/config/env');
    const path = await import('node:path');
    repo.setSetting('secret:gemini', secretCipher(path.join(dataPaths().root, 'data', '.secret-key')).encrypt(MOCK_KEYS.gemini));
    repo.setSetting('ai', { provider: 'gemini', geminiModel: 'gemini-3.8-flash', geminiPdfFallback: false, onlineConsent: true });
    const st = (await request(app).get('/api/ai/status').set(H)).body.ai;
    expect(st.provider).toBe('cloud');
    expect(st.settings).toMatchObject({ cloudProvider: 'gemini', cloudModel: 'gemini-3.8-flash', importAssist: false });
    expect(st.settings).not.toHaveProperty('cloudPdfFallback');
    expect(st.online).toMatchObject({ configured: true, provider: 'gemini', model: 'gemini-3.8-flash' });
    expect(repo.getSetting('secret:gemini', null)).toBeNull();
  });
});

describe('Online mode', () => {
  it('is off by default and cannot be turned on without consent', async () => {
    const { app } = await core();
    const st = (await request(app).get('/api/ai/status').set(H)).body.ai;
    expect(st.provider).toBe('local');
    expect(st.online.configured).toBe(false);
    const r = await request(app).put('/api/ai/settings').set(H).send({ ...DEFAULT_AI_SETTINGS, provider: 'cloud' });
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/sent to your online AI provider/);
  });

  it('Gemini: structured requests with the key header', async () => {
    const { app } = await onlineCore('gemini');
    cloud!.state.reply = () => ({ ok: true, echo: 'resume' });
    const r = await request(app).post('/api/ai/test').set(H);
    expect(r.body).toMatchObject({ ok: true, model: 'gemini-3.5-flash-lite' });
    const sent = cloud!.state.requests[0];
    const gc = sent.body.generationConfig as Record<string, unknown>;
    expect(gc.responseMimeType).toBe('application/json');
    expect((gc.responseJsonSchema as { type: string }).type).toBe('object');
    expect(JSON.stringify(sent.body.systemInstruction)).toContain('JSON health check');
    expect((await request(app).get('/api/ai/status').set(H)).body.ai.state).toBe('online');
  });

  it('OpenAI-compatible: chat completions with JSON mode, adapting to rejected parameters', async () => {
    const { app } = await onlineCore('openai');
    let n = 0;
    cloud!.state.reply = (body) => {
      n++;
      if ('temperature' in body) throw { status: 400, body: { error: { message: "Unsupported value: 'temperature' does not support 0.2 with this model." } } };
      return { ok: true, echo: 'resume' };
    };
    const r = await request(app).post('/api/ai/test').set(H);
    expect(r.body).toMatchObject({ ok: true, model: 'gpt-6-luna' });
    expect(n).toBe(2);
    const sent = cloud!.state.requests.at(-1)!;
    expect(sent.body).toMatchObject({ model: 'gpt-6-luna', response_format: { type: 'json_object' } });
    expect(sent.body).toHaveProperty('max_completion_tokens');
    expect((sent.body.messages as Array<{ role: string }>).map((m) => m.role)).toEqual(['system', 'user']);
  });

  it('Anthropic: Messages API with structured output', async () => {
    const { app } = await onlineCore('anthropic');
    cloud!.state.reply = () => ({ ok: true, echo: 'resume' });
    const r = await request(app).post('/api/ai/test').set(H);
    expect(r.body).toMatchObject({ ok: true, model: 'claude-haiku-5-5' });
    const sent = cloud!.state.requests.at(-1)!;
    expect(sent.body).toMatchObject({ model: 'claude-haiku-5-5', output_config: { format: { type: 'json_schema' } } });
    expect(typeof sent.body.system).toBe('string');
    expect((sent.body.output_config as { format: { schema: { additionalProperties: boolean } } }).format.schema.additionalProperties).toBe(false);
  });

  it('Perplexity: Agent API', async () => {
    const { app } = await onlineCore('perplexity');
    cloud!.state.reply = () => ({ ok: true, echo: 'resume' });
    const r = await request(app).post('/api/ai/test').set(H);
    expect(r.body).toMatchObject({ ok: true, model: 'perplexity/sonar' });
    expect(cloud!.state.requests.at(-1)!.body).toHaveProperty('instructions');
  });

  it('retries once on malformed output, then falls back to Local AI (never the other way round)', async () => {
    oll = await startMockOllama();
    const { app } = await onlineCore('openai', { ollamaUrl: oll.url });
    let calls = 0;
    cloud!.state.reply = () => { calls++; return 'not json'; };
    oll.state.reply = () => ({ ok: true, echo: 'resume' });
    const r = await ai().generate(healthCheckTask, { word: 'resume' }, { cache: false });
    expect(calls).toBe(2);
    expect(r.via).toBe('local');
    expect(r.notice).toMatch(/Local AI was used instead/);
    await request(app).put('/api/ai/settings').set(H).send({ provider: 'local' });
    const before = cloud!.state.requests.length;
    oll.state.reply = () => { throw new Error('model requires more system memory'); };
    await expect(ai().generate(healthCheckTask, { word: 'x' }, { cache: false })).rejects.toBeTruthy();
    expect(cloud!.state.requests.length).toBe(before);
  });

  it('maps quota and outage errors to clear messages naming the provider', async () => {
    const { app } = await onlineCore('groq');
    cloud!.state.reply = () => { throw { status: 429, body: { error: { message: 'Rate limit reached for model' } } }; };
    const r = await request(app).post('/api/ai/test').set(H);
    expect(r.body).toMatchObject({ ok: false, kind: 'online_quota' });
    expect(r.body.ai.online.lastError).toMatch(/Groq/);
  });

  it('"Use AI to help import" only classifies: labels and indices, then the rules rebuild the document', async () => {
    for (const provider of ['gemini', 'anthropic', 'groq'] as const) {
      await cloud?.close();
      await onlineCore(provider);
      let sent = '';
      cloud!.state.reply = (body) => {
        sent = JSON.stringify(body);
        const index = Number(/section_headings>[^[]*\[\{\\"index\\":(\d+)/.exec(sent)?.[1] ?? -1);
        return { titles: [{ key: 'experience:0', title: 0 }], headings: [{ index, kind: 'education' }] };
      };
      const off = await parseUpload(await ambiguousPdf(), 'meera.pdf', { useAI: false });
      expect(off.aiUsed).toBe(false);
      expect(off.document.experience[0]).toMatchObject({ role: 'Orbit Retail', company: 'Data Platform' });
      expect(off.document.customSections.map((c) => c.title)).toEqual(['STUDIES']);

      const r = await parseUpload(await ambiguousPdf(), 'meera.pdf', { useAI: true });
      expect(r.aiUsed).toBe(true);
      expect(r.parsedBy).toBe('cloud');
      // the file itself is never sent, only the open questions
      expect(sent).not.toContain('base64');
      expect(sent).not.toContain('inlineData');
      expect(sent).not.toContain('Built dashboards');
      expect(r.document.experience[0]).toMatchObject({ role: 'Data Platform', company: 'Orbit Retail', startDate: 'Jun 2024', endDate: 'Aug 2024' });
      expect(r.document.experience[0].bullets).toEqual(off.document.experience[0].bullets);
      expect(r.document.customSections).toEqual([]);
      expect(r.document.education[0]).toMatchObject({ institution: 'Anna University' });
      expect(r.fidelity).toMatchObject({ coverage: 1, unplacedLines: [], newWords: [] });
    }
  });

  it('AI labels that do not fit the questions are ignored, and a failing AI keeps the rules result', async () => {
    await onlineCore('gemini');
    cloud!.state.reply = () => ({ titles: [{ key: 'experience:7', title: 0 }, { key: 'experience:0', title: 5 }], headings: [{ index: 0, kind: 'skills' }] });
    const odd = await parseUpload(await ambiguousPdf(), 'meera.pdf', { useAI: true });
    expect(odd.aiUsed).toBe(false);
    expect(odd.document.experience[0]).toMatchObject({ role: 'Orbit Retail', company: 'Data Platform' });
    await cloud?.close();
    await onlineCore('gemini');
    cloud!.state.reply = () => { throw { status: 503, body: { error: { message: 'overloaded' } } }; };
    const down = await parseUpload(await ambiguousPdf(), 'meera.pdf', { useAI: true });
    expect(down.aiUsed).toBe(false);
    expect(down.document.experience[0].bullets).toHaveLength(2);
    expect(down.warnings.join(' ')).toMatch(/rule-based result was used/);
  });

  it('Local mode with the setting on sends nothing online', async () => {
    oll = await startMockOllama();
    oll.state.reply = () => ({ titles: [{ key: 'experience:0', title: 0 }], headings: [] });
    const { app } = await onlineCore('groq', { ollamaUrl: oll.url });
    await request(app).put('/api/ai/settings').set(H).send({ provider: 'local' });
    const n = cloud!.state.requests.length;
    const r = await parseUpload(await ambiguousPdf(), 'r.pdf', { useAI: true });
    expect(cloud!.state.requests.length).toBe(n);
    expect(r.parsedBy).toBe('local-ai');
    expect(r.document.experience[0]).toMatchObject({ role: 'Data Platform', company: 'Orbit Retail' });
  });

  it.each(['openai', 'anthropic', 'gemini'] as const)('%s: never receives email, phone or profile links in prompt text', async (provider: CloudProviderId) => {
    await onlineCore(provider as MockProvider);
    const text = 'Meera Iyer\nmeera.iyer@example.com | +91 90000 11111 | linkedin.com/in/meera-iyer\nEXPERIENCE\nData Analyst Intern, Orbit Retail   Jun 2024 - Aug 2024\n2019 2020 2021 2022';
    cloud!.state.reply = (body) => {
      const sent = JSON.stringify(body);
      return { personal: { name: 'Meera Iyer', email: sent.match(/\[EMAIL_\d+\]/)?.[0] ?? '', phone: sent.match(/\[PHONE_\d+\]/)?.[0] ?? '', linkedin: sent.match(/\[LINK_\d+\]/)?.[0] ?? '' }, summary: '', experience: [], education: [], skills: { technical: [], tools: [], softSkills: [] } };
    };
    const r = await ai().generate(contactEchoTask, { text }, { cache: false });
    const sent = JSON.stringify(cloud!.state.requests.at(-1)!.body);
    expect(sent).not.toContain('meera.iyer@example.com');
    expect(sent).not.toContain('90000 11111');
    expect(sent).not.toContain('linkedin.com/in/meera-iyer');
    expect(sent).toContain('2019 2020 2021 2022');
    expect(r.output.personal).toMatchObject({ email: 'meera.iyer@example.com', phone: '+91 90000 11111', linkedin: 'linkedin.com/in/meera-iyer' });
  });

  it('redaction leaves dates and ordinary numbers alone', () => {
    const r = redactContactDetails('May 2025 - Jul 2025, 2019-2020, CGPA 8.7/10, (555) 123-4567, a@b.co, a@b.co');
    expect(r.text).toBe('May 2025 - Jul 2025, 2019-2020, CGPA 8.7/10, [PHONE_1], [EMAIL_1], [EMAIL_1]');
    expect(r.restore({ x: ['[PHONE_1] / [EMAIL_1]'] })).toEqual({ x: ['(555) 123-4567 / a@b.co'] });
  });

  it('converts zod JSON schema to the subset Gemini accepts', () => {
    const out = toGeminiSchema({ type: 'object', $schema: 'x', additionalProperties: false, properties: { a: { type: 'string', maxLength: 5, default: '' } }, required: ['a'] });
    expect(out).toEqual({ type: 'object', properties: { a: { type: 'string' } }, required: ['a'] });
  });
});
