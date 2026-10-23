import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_JOBS, DEMO_RESUME } from '@resumeforge/shared';
import type { createApp } from '../src/app';
import { renderResumePdf } from '../src/services/export/pdf';
import { auth, setupTestCore, startMockOllama, type MockOllama } from './helpers';

let app: ReturnType<typeof createApp>;
let mock: MockOllama | null = null;

afterEach(async () => {
  await mock?.close();
  mock = null;
});

const H = auth();

describe('local API guard', () => {
  beforeEach(async () => {
    ({ app } = await setupTestCore());
  });

  it('rejects requests without the per-launch app token', async () => {
    expect((await request(app).get('/api/health')).status).toBe(401);
    expect((await request(app).get('/api/resumes').set('X-RF-Token', 'wrong-token-wrong-token')).status).toBe(401);
    expect((await request(app).get('/api/resumes').set('Authorization', 'Bearer nope')).status).toBe(401);
    expect((await request(app).get('/api/health').set(H)).body.ok).toBe(true);
    expect((await request(app).get('/api/health').set('Authorization', `Bearer ${H['X-RF-Token']}`)).status).toBe(200);
  });

  it('rejects other hosts (DNS rebinding) and web-page origins', async () => {
    expect((await request(app).get('/api/health').set(H).set('Host', 'evil.example.com')).status).toBe(403);
    expect((await request(app).get('/api/health').set(H).set('Origin', 'https://evil.example.com')).status).toBe(403);
    // the UI served by the core itself (desktop app) is same-origin
    expect((await request(app).get('/api/health').set(H).set('Host', '127.0.0.1:4567').set('Origin', 'http://127.0.0.1:4567')).status).toBe(200);
    expect((await request(app).get('/api/health').set(H).set('Host', '127.0.0.1:4567').set('Origin', 'http://127.0.0.1:9999')).status).toBe(403);
    expect((await request(app).get('/api/health').set(H).set('Origin', 'http://localhost:5173')).status).toBe(200);
  });

  it('reports a local-only configuration', async () => {
    const cfg = await request(app).get('/api/config').set(H);
    expect(cfg.status).toBe(200);
    expect(cfg.body.ai.state).toMatch(/not_running|not_installed/);
    expect(cfg.body.ai.ollama.url).toMatch(/^http:\/\/127\.0\.0\.1:/);
    const privacy = await request(app).get('/api/privacy').set(H);
    expect(privacy.body).toMatchObject({ ai: 'local', cloudLLM: 'disabled', uploads: 'local', storageLocation: 'local', internetRequired: false, telemetry: 'off' });
  });
});

describe('API workflow', () => {
  beforeEach(async () => {
    ({ app } = await setupTestCore());
  });

  it('runs the full workflow: upload → create → match → optimize → apply → export', async () => {
    const pdf = await renderResumePdf(DEMO_RESUME);
    const up = await request(app).post('/api/resumes/upload').set(H).attach('file', pdf, { filename: 'resume.pdf', contentType: 'application/pdf' });
    expect(up.status).toBe(200);
    expect(up.body.document.personal.name).toBe('Alex Kumar');

    const created = await request(app).post('/api/resumes').set(H).send({ title: 'Uploaded', document: up.body.document, source: 'upload' });
    expect(created.status).toBe(201);
    const vid = created.body.resume.id;

    const job = await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description, status: 'saved' });
    expect(job.body.job.intelligence.role).toBe('Machine Learning Engineer');

    const match = await request(app).post('/api/analyze/match').set(H).send({ versionId: vid, jobId: job.body.job.id });
    expect(match.status).toBe(200);
    const report = match.body.report;
    expect(report.scores.mode).toBe('job');
    expect(report.scores.atsComponents).toHaveLength(8);
    expect(report.match.missing.map((k: { term: string }) => k.term)).toContain('Docker');

    const plan = await request(app).post('/api/optimize/resume').set(H).send({ versionId: vid, jobId: job.body.job.id });
    expect(plan.status).toBe(200);
    const opps = plan.body.plan.opportunities as Array<{ id: string; patch?: unknown; truthStatus?: string; type: string; title: string }>;
    const kw = opps.filter((o) => o.type === 'keyword');
    expect(kw.filter((o) => !o.title.startsWith('State')).every((o) => !o.patch && o.truthStatus === 'UNSUPPORTED')).toBe(true);
    const supported = opps.filter((o) => o.patch && o.truthStatus === 'SUPPORTED');
    expect(supported.length).toBeGreaterThan(0);

    const apply = await request(app).post('/api/optimize/apply').set(H).send({
      versionId: vid,
      analysisId: plan.body.plan.analysisId,
      decisions: supported.map((o) => ({ suggestionId: o.id, action: 'accept' })),
      suggestions: opps,
      saveAs: { name: 'Optimized for Nimbus' },
    });
    expect(apply.status).toBe(200);
    expect(apply.body.version.name).toBe('Optimized for Nimbus');
    expect(apply.body.results.filter((r: { applied: boolean }) => r.applied).length).toBe(supported.length);

    const exp = await request(app).get(`/api/export/${apply.body.version.id}/pdf`).set(H);
    expect(exp.status).toBe(200);
    expect(exp.headers['content-type']).toBe('application/pdf');
    const validation = JSON.parse(Buffer.from(exp.headers['x-ats-validation'], 'base64url').toString());
    expect(validation.checks.filter((c: { ok: boolean }) => !c.ok)).toEqual([]);
    expect((await request(app).get(`/api/export/${vid}/docx`).set(H)).status).toBe(200);
    expect((await request(app).get(`/api/export/${vid}/json`).set(H)).status).toBe(200);

    const analytics = await request(app).get('/api/analytics/overview').set(H);
    expect(analytics.body.suggestionsFixed).toBe(supported.length);
    expect(analytics.body.analysesRun).toBeGreaterThanOrEqual(2);
    expect(analytics.body.jobsAnalyzed).toBe(1);
    expect(analytics.body.applications).toBe(0);
    expect(typeof analytics.body.atsReadyResumes).toBe('number');
    expect(analytics.body.averageReadiness).toBeGreaterThan(0);
    expect(analytics.body.topSkillGap?.skill).toBeTruthy();
  });

  it('tracks applications with the full status set, interview date and offer', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const job = await request(app).post('/api/jobs').set(H).send({ company: 'Nimbus', role: 'ML Engineer', description: '', status: 'applied', resumeVersionId: vid, appliedAt: '2026-09-01' });
    expect(job.status).toBe(201);
    const id = job.body.job.id;
    for (const status of ['online_assessment', 'interview', 'offer', 'rejected', 'saved']) {
      const r = await request(app).put(`/api/jobs/${id}`).set(H).send({ status });
      expect(r.status).toBe(200);
      expect(r.body.job.status).toBe(status);
    }
    const upd = await request(app).put(`/api/jobs/${id}`).set(H).send({ status: 'interview', interviewAt: '2026-10-12T15:00', offer: '', notes: 'Prepare system design' });
    expect(upd.body.job).toMatchObject({ status: 'interview', interviewAt: '2026-10-12T15:00', notes: 'Prepare system design', resumeVersionId: vid });
    expect((await request(app).put(`/api/jobs/${id}`).set(H).send({ status: 'hired' })).status).toBe(400);
    expect((await request(app).get('/api/analytics/overview').set(H)).body.applications).toBe(1);
  });

  it('refuses to apply UNSUPPORTED content even if the client claims otherwise', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const forged = {
      id: 's_forged',
      truthStatus: 'SUPPORTED',
      patch: { op: 'replace_text', target: { section: 'experience', itemId: 'exp_xyz', field: 'bullets', index: 0 }, value: 'Led a team of 8 engineers to ship ML models with PyTorch, improving accuracy by 35%.', expected: 'Worked on machine learning models.' },
    };
    const res = await request(app).post('/api/optimize/apply').set(H).send({ versionId: vid, decisions: [{ suggestionId: 's_forged', action: 'accept' }], suggestions: [forged] });
    expect(res.status).toBe(200);
    expect(res.body.results[0].applied).toBe(false);
    const after = await request(app).get(`/api/resumes/${vid}`).set(H);
    expect(after.body.resume.document.experience[0].bullets[0]).toBe('Worked on machine learning models.');
  });

  it('improves a single bullet and generates summaries when the local AI is unavailable', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const b = await request(app).post('/api/improve/bullet').set(H).send({ versionId: vid, itemId: 'exp_xyz', bullet: 'Responsible for maintaining REST APIs built with Node.js and PostgreSQL.' });
    expect(b.body.aiUsed).toBe(false);
    expect(b.body.notice).toMatch(/Local AI unavailable/);
    expect(b.body.suggestions[0].text).toBe('Maintained REST APIs built with Node.js and PostgreSQL.');
    expect(b.body.suggestions[0].truthStatus).toBe('SUPPORTED');
    const s = await request(app).post('/api/generate/summary').set(H).send({ versionId: vid });
    expect(s.body.variants.length).toBeGreaterThanOrEqual(2);
    expect(s.body.variants.every((v: { truthStatus: string }) => v.truthStatus !== 'UNSUPPORTED')).toBe(true);
  });

  it('rejects oversized and invalid uploads without leaking internals', async () => {
    const res = await request(app).post('/api/resumes/upload').set(H).attach('file', Buffer.from('MZ\x90\x00binary'), { filename: 'evil.exe' });
    expect(res.status).toBe(415);
    expect(JSON.stringify(res.body)).not.toMatch(/stack|at \w+ \(/);
    const disguised = await request(app).post('/api/resumes/upload').set(H).attach('file', Buffer.from('MZ\x90\x00binary'), { filename: 'resume.pdf', contentType: 'application/pdf' });
    expect([400, 415, 422]).toContain(disguised.status);
    const big = await request(app).post('/api/resumes/upload').set(H).attach('file', Buffer.alloc(9 * 1024 * 1024, 32), { filename: 'big.txt' });
    expect(big.status).toBe(413);
  });

  it('keeps version history and restores snapshots', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    await request(app).put(`/api/resumes/${vid}`).set(H).send({ document: { ...DEMO_RESUME, summary: 'Changed.' }, snapshotReason: 'manual' });
    const hist = await request(app).get(`/api/resumes/${vid}/history`).set(H);
    expect(hist.body.history).toHaveLength(1);
    const restored = await request(app).post(`/api/resumes/${vid}/history/${hist.body.history[0].id}/restore`).set(H);
    expect(restored.body.resume.document.summary).toBe(DEMO_RESUME.summary);
  });

  it('applies the resume defaults from Settings to new blank and uploaded resumes', async () => {
    await request(app).put('/api/me').set(H).send({ preferences: { defaultTemplate: 'technical', paper: 'LETTER', margins: 'wide', font: 'serif' } });
    const blank = await request(app).post('/api/resumes').set(H).send({ title: 'Blank' });
    expect(blank.body.resume.document.layout).toMatchObject({ template: 'technical', paper: 'LETTER', margins: 'wide', font: 'serif' });
    const sample = await request(app).post('/api/resumes').set(H).send({ title: 'Sample', document: DEMO_RESUME });
    expect(sample.body.resume.document.layout.template).toBe(DEMO_RESUME.layout.template);
  });

  it('deletes all local data on request', async () => {
    await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME });
    await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description });
    expect((await request(app).delete('/api/me/data').set(H).send({})).status).toBe(400);
    expect((await request(app).delete('/api/me/data').set(H).send({ confirm: 'DELETE' })).status).toBe(204);
    expect((await request(app).get('/api/resumes').set(H)).body.resumes).toEqual([]);
    expect((await request(app).get('/api/jobs').set(H)).body.jobs).toEqual([]);
    const privacy = await request(app).get('/api/privacy').set(H);
    expect(privacy.body.storage).toMatchObject({ resumes: 0, jobs: 0, analyses: 0 });
  });
});

describe('API with the local AI (mock Ollama)', () => {
  beforeEach(async () => {
    mock = await startMockOllama();
    ({ app } = await setupTestCore({ ollamaUrl: mock.url }));
  });

  it('classifies AI rewrites with TruthGuard (fabrications are blocked)', async () => {
    mock!.state.reply = (body) => {
      const user = String((body.messages as Array<{ content: string }>)[1].content);
      if (/rewrites/.test(user)) {
        return {
          rewrites: [
            { ref: 'b1', text: 'Developed machine learning models for 50,000 users using PyTorch.', rationale: 'stronger', selfAssessment: 'SUPPORTED', needsMetric: false },
            { ref: 'b2', text: 'Contributed to website development.', rationale: 'clearer', selfAssessment: 'SUPPORTED', needsMetric: true },
          ],
        };
      }
      if (/conservative/.test(user)) return { conservative: 'Software Engineering Intern experienced with Python, React and Node.js.', technical: 'Engineer skilled in Python, React, Node.js and SQL.', targeted: 'Engineer with Python and SQL experience relevant to ML roles.' };
      return {};
    };
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const plan = await request(app).post('/api/optimize/resume').set(H).send({ versionId: vid });
    expect(plan.status).toBe(200);
    expect(plan.body.plan.aiUsed).toBe(true);
    expect(plan.body.plan.aiProvider).toBe('qwen2.5:1.5b');
    const aiOpps = plan.body.plan.opportunities.filter((o: { source: string }) => o.source === 'ai');
    const fabricated = aiOpps.find((o: { suggested?: string }) => o.suggested?.includes('50,000'));
    expect(fabricated.truthStatus).toBe('UNSUPPORTED');
    expect(fabricated.patch).toBeUndefined();
    // every prompt marks the resume as untrusted data and talks only to the local mock
    for (const chat of mock!.state.chats) {
      expect(String((chat.messages as Array<{ content: string }>)[1].content)).toMatch(/untrusted user data/);
    }
  });

  it('semantic evidence cites only real resume fragments and never changes the score', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const jobId = (await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description })).body.job.id;
    const before = (await request(app).post('/api/analyze/match').set(H).send({ versionId: vid, jobId })).body.report.readiness.score;
    mock!.state.reply = (body) => {
      const user = String((body.messages as Array<{ content: string }>)[1].content);
      const terms = JSON.parse(user.match(/Requirements: (\[.*\])/)![1]) as Array<{ term: string }>;
      return { matches: terms.map((t, i) => ({ term: t.term, status: i === 0 ? 'strong' : i === 1 ? 'supporting' : 'none', evidence: i === 0 ? ['f2'] : i === 1 ? ['f999'] : [], note: 'n' })) };
    };
    const r = await request(app).post('/api/analyze/evidence').set(H).send({ versionId: vid, jobId });
    expect(r.status).toBe(200);
    expect(r.body.items[0].semantic).toBe('strong');
    expect(r.body.items[0].evidence[0].text.length).toBeGreaterThan(0);
    // a citation that does not exist is not evidence
    expect(r.body.items[1].semantic).toBe('none');
    expect(r.body.disclaimer).toMatch(/never changes/);
    const after = (await request(app).post('/api/analyze/match').set(H).send({ versionId: vid, jobId })).body.report.readiness.score;
    expect(after).toBe(before);
  });

  it('AI review drops suggestions that invent numbers and keeps only real missing keywords', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const jobId = (await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description })).body.job.id;
    mock!.state.reply = () => ({
      strengths: ['Clear project descriptions'],
      weaknesses: ['Bullets lack outcomes'],
      suggestions: ['Say the model improved accuracy by 35%', 'Add the dataset size if you have it'],
      missingKeywords: ['Docker', 'Quantum Basket Weaving'],
      questionsForUser: ['How many records was the dataset?'],
    });
    const r = await request(app).post('/api/analyze/review').set(H).send({ versionId: vid, jobId });
    expect(r.status).toBe(200);
    expect(r.body.suggestions).toEqual(['Add the dataset size if you have it']);
    expect(r.body.filtered).toBe(1);
    expect(r.body.missingKeywords).toEqual(['Docker']);
  });

  it('AI review actions point at real lines, pass TruthGuard, and carry their measured score effect', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const jobId = (await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description })).body.job.id;
    mock!.state.reply = (body) => {
      const prompt = JSON.stringify(body);
      const ref = (needle: string) => prompt.match(new RegExp(`(F\\d+) \\[[^\\]]*\\] ${needle}`))?.[1] ?? 'F0';
      return {
        strengths: [], weaknesses: [], suggestions: [], missingKeywords: [], questionsForUser: [],
        actions: [
          { ref: ref('Worked on machine'), problem: 'Vague', change: 'Name the framework', rewrite: 'Built machine learning models with TensorFlow.' },
          { ref: ref('Responsible for maintaining'), problem: 'Opens with weak phrasing', change: 'Lead with the action', rewrite: 'Maintained REST APIs built with Node.js and PostgreSQL.' },
          { ref: ref('Helped with website'), problem: 'No scope', change: 'Add scale', rewrite: 'Developed 40 website pages.' },
          { ref: 'F99', problem: 'Not a real line', change: 'x', rewrite: 'y' },
        ],
      };
    };
    const r = await request(app).post('/api/analyze/review').set(H).send({ versionId: vid, jobId });
    expect(r.status).toBe(200);
    const actions = r.body.actions as Array<{ where: string; original: string; rewrite?: string; truthStatus?: string; patch?: unknown; impact?: { overall: number; quality: number; kind: string } }>;
    // the made-up line reference is dropped; the other three stay as advice
    expect(actions).toHaveLength(3);
    // the verified rewrite comes first, with a measured, positive effect and a one-click patch
    expect(actions[0]).toMatchObject({ original: 'Responsible for maintaining REST APIs built with Node.js and PostgreSQL.', rewrite: 'Maintained REST APIs built with Node.js and PostgreSQL.', truthStatus: 'SUPPORTED' });
    expect(actions[0].where).toMatch(/XYZ Technologies/);
    expect(actions[0].impact).toMatchObject({ kind: 'measured' });
    expect(actions[0].impact!.quality).toBeGreaterThan(0);
    expect(actions[0].patch).toBeTruthy();
    // a new technology (TensorFlow) and an invented number are never offered as rewrites
    expect(actions.find((a) => a.original.startsWith('Worked on'))!.rewrite).toBeUndefined();
    expect(actions.find((a) => a.original.startsWith('Helped with'))!.rewrite).toBeUndefined();
    expect(r.body.filtered).toBeGreaterThanOrEqual(3);
    // the verified action can be applied through the normal approval flow (to a tailored copy)
    const a0 = actions[0] as { patch: unknown };
    const applied = await request(app).post('/api/readiness/apply').set(H).send({ versionId: vid, jobId, changes: [{ id: 'r1', patch: a0.patch, pass: 1, title: 'AI review', claimClass: 'derived', source: 'ai' }] });
    expect(applied.status).toBe(200);
    expect(applied.body.version.document.experience[0].bullets[1]).toBe('Maintained REST APIs built with Node.js and PostgreSQL.');
  });

  it('every recommendation carries its measured effect, best first, with a step-by-step fix plan', async () => {
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const jobId = (await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description })).body.job.id;
    const r = await request(app).post('/api/readiness/check').set(H).send({ versionId: vid, jobId });
    expect(r.status).toBe(200);
    const sugs = r.body.report.suggestions as Array<{ priority: number; patch?: unknown; impact?: { kind: string; overall: number; match: number | null }; title: string }>;
    expect(sugs.every((s, i) => i === 0 || sugs[i - 1].priority >= s.priority)).toBe(true);
    expect(sugs.filter((s) => s.patch).every((s) => s.impact?.kind === 'measured')).toBe(true);
    const missing = sugs.find((s) => s.title.startsWith('Missing keyword:'));
    expect(missing?.impact?.kind).toBe('potential');
    expect(missing?.impact?.match ?? 0).toBeGreaterThan(0);
    const plan = r.body.report.fixPlan;
    expect(plan.start.overall).toBe(r.body.report.scores.overall);
    // every step keeps every score at least where it was, and the plan ends higher than it started
    for (let i = 1; i < plan.steps.length; i++) {
      expect(plan.steps[i].overall).toBeGreaterThanOrEqual(plan.steps[i - 1].overall);
      expect(plan.steps[i].ats).toBeGreaterThanOrEqual(plan.steps[i - 1].ats);
      expect(plan.steps[i].quality).toBeGreaterThanOrEqual(plan.steps[i - 1].quality);
    }
    if (plan.steps.length) expect(plan.end.quality + plan.end.ats + plan.end.overall).toBeGreaterThan(plan.start.quality + plan.start.ats + plan.start.overall);
    if (plan.steps.length) expect(plan.end.overall).toBe(plan.steps.at(-1).overall);
  });

  it('optimization preview saves nothing; approving applies only the chosen changes to a copy', async () => {
    mock!.state.reply = () => ({ rewrites: [] });
    const vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
    const jobId = (await request(app).post('/api/jobs').set(H).send({ description: DEMO_JOBS[0].description })).body.job.id;
    const listBefore = (await request(app).get('/api/resumes').set(H)).body.resumes.length;

    const preview = await request(app).post('/api/readiness/optimize').set(H).send({ versionId: vid, jobId, useAI: false });
    expect(preview.status).toBe(200);
    expect(preview.body.preview).toBe(true);
    expect((await request(app).get('/api/resumes').set(H)).body.resumes.length).toBe(listBefore);
    const master = (await request(app).get(`/api/resumes/${vid}`).set(H)).body.resume.document;
    expect(master).toEqual((await request(app).get(`/api/resumes/${vid}`).set(H)).body.resume.document);
    expect(master.experience[0].bullets).toEqual(DEMO_RESUME.experience[0].bullets);

    const applicable = (preview.body.changes as Array<{ id: string; patch?: unknown; pass: number; title: string; claimClass: string; source: string }>).filter((c) => c.patch);
    expect(applicable.length).toBeGreaterThan(0);
    const chosen = applicable.slice(0, 1);
    const apply = await request(app).post('/api/readiness/apply').set(H).send({ versionId: vid, jobId, changes: chosen });
    expect(apply.status).toBe(200);
    expect(apply.body.preview).toBe(false);
    expect(apply.body.createdTailored).toBe(true);
    expect(apply.body.version.id).not.toBe(vid);
    expect(apply.body.changes).toHaveLength(1);
    // the master resume is never overwritten
    expect((await request(app).get(`/api/resumes/${vid}`).set(H)).body.resume.document.experience[0].bullets).toEqual(DEMO_RESUME.experience[0].bullets);

    // a tampered change is re-verified on the server and skipped
    const forged = { ...chosen[0], id: 'forged', claimClass: 'verified', patch: { op: 'replace_text', target: { section: 'experience', itemId: 'exp_xyz', field: 'bullets', index: 0 }, value: 'Led 12 engineers and grew revenue 300%.', expected: 'Worked on machine learning models.' } };
    const bad = await request(app).post('/api/readiness/apply').set(H).send({ versionId: vid, jobId, changes: [forged] });
    expect(bad.status).toBe(200);
    expect(bad.body.skipped.map((s: { id: string }) => s.id)).toContain('forged');
    expect(bad.body.changes).toHaveLength(0);
  });
});
