import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_JOBS, DEMO_RESUME, READINESS_DISCLAIMER, type AutoOptimizeResult, type ReadinessResult } from '@resumeforge/shared';
import type { createApp } from '../src/app';
import { auth, setupTestCore } from './helpers';

let app: ReturnType<typeof createApp>;

async function createResume(doc = DEMO_RESUME) {
  const r = await request(app).post('/api/resumes').set(auth()).send({ title: 'Master', document: doc });
  expect(r.status).toBe(201);
  return r.body.resume as { id: string; isMaster: boolean };
}

describe('ATS Readiness API', () => {
  beforeEach(async () => {
    ({ app } = await setupTestCore());
  });

  it('requires a job description', async () => {
    const v = await createResume();
    const r = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id });
    expect(r.status).toBe(400);
  });

  it('checks readiness against a pasted job, measured on the exported PDF, and saves the job', async () => {
    const v = await createResume();
    const r = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id, company: 'Nimbus Analytics', role: 'Machine Learning Engineer', location: 'Bengaluru', description: DEMO_JOBS[0].description });
    expect(r.status).toBe(200);
    const body = r.body as ReadinessResult;
    expect(body.readiness.exportVerified).toBe(true);
    expect(body.exportValidation.checks.length).toBeGreaterThan(3);
    expect(body.readiness.disclaimer).toBe(READINESS_DISCLAIMER);
    expect(body.readiness.jobContext?.basis).toContain('Nimbus Analytics Machine Learning Engineer');
    expect(body.readiness.categories.map((c) => c.key)).toEqual(['parsing', 'keywords', 'relevance', 'skills', 'structure', 'quality', 'formatting', 'completeness']);
    expect(body.readiness.ready).toBe(body.readiness.score >= 80 && body.readiness.criticalChecks.every((c) => c.passed));
    expect(body.jobId).toBeTruthy();
    const jobs = await request(app).get('/api/jobs').set(auth());
    expect(jobs.body.jobs[0].location).toBe('Bengaluru');
    expect(jobs.body.jobs[0].atsScore).toBe(body.readiness.score);
  });

  it('optimizes in at most 3 verified passes into a tailored copy and never touches the master', async () => {
    const v = await createResume();
    const before = (await request(app).get(`/api/resumes/${v.id}`).set(auth())).body.resume.document;
    const r = await request(app).post('/api/readiness/optimize').set(auth()).send({ versionId: v.id, description: DEMO_JOBS[0].description, company: 'Nimbus Analytics', role: 'Machine Learning Engineer', preview: false });
    expect(r.status).toBe(200);
    const body = r.body as AutoOptimizeResult;
    expect(body.passes.length).toBeLessThanOrEqual(3);
    expect(body.after.readiness).toBeGreaterThanOrEqual(body.before.readiness);
    expect(body.after.quality).toBeGreaterThanOrEqual(body.before.quality);
    expect(body.deltas).toHaveLength(8);
    for (const c of body.changes) expect(['verified', 'user-provided', 'derived']).toContain(c.claimClass);
    if (body.changes.length) {
      expect(body.createdTailored).toBe(true);
      expect(body.version.id).not.toBe(v.id);
      expect(body.version.isMaster).toBe(false);
      expect(body.version.name).toBe('Nimbus Analytics — Machine Learning Engineer');
      expect(body.version.jobId).toBe(body.jobId);
    }
    const after = (await request(app).get(`/api/resumes/${v.id}`).set(auth())).body.resume.document;
    expect(after).toEqual(before);

    // running again on the tailored copy updates it in place (with a snapshot), never creating more copies
    if (body.createdTailored) {
      const again = await request(app).post('/api/readiness/optimize').set(auth()).send({ versionId: body.version.id, jobId: body.jobId, preview: false });
      expect(again.status).toBe(200);
      expect((again.body as AutoOptimizeResult).createdTailored).toBe(false);
      expect((again.body as AutoOptimizeResult).version.id).toBe(body.version.id);
    }
  });

  it('rebuilds a bullet only from the facts the user supplied', async () => {
    const v = await createResume();
    const proj = DEMO_RESUME.projects[0];
    const original = proj.bullets[0];
    const r = await request(app).post('/api/improve/with-facts').set(auth()).send({
      versionId: v.id,
      target: { section: 'projects', itemId: proj.id, index: 0 },
      original,
      facts: { datasetSize: '12,000 resumes', accuracy: '91%' },
      apply: true,
    });
    expect(r.status).toBe(200);
    expect(r.body.claimClass).toBe('user-provided');
    expect(r.body.applied).toBe(true);
    expect(r.body.text).toContain('12,000 resumes');
    expect(r.body.text).toContain('91% accuracy');
    const doc = r.body.version.document;
    expect(doc.projects[0].bullets[0]).toBe(r.body.text);
    expect(doc.provenance[`projects:${proj.id}:bullets:0`]).toBe('user-provided');

    const empty = await request(app).post('/api/improve/with-facts').set(auth()).send({ versionId: v.id, target: { section: 'projects', itemId: proj.id, index: 0 }, original: r.body.text, facts: {} });
    expect(empty.status).toBe(400);
    const stale = await request(app).post('/api/improve/with-facts').set(auth()).send({ versionId: v.id, target: { section: 'projects', itemId: proj.id, index: 0 }, original, facts: { users: '40' } });
    expect(stale.status).toBe(409);
  });

  it('blocks ATS Ready while unverified statements remain, until the user confirms them', async () => {
    const e = DEMO_RESUME.experience[0];
    const key = `experience:${e.id}:bullets:0`;
    const v = await createResume({ ...DEMO_RESUME, provenance: { [key]: 'needs-verification' } });
    const check = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id, description: DEMO_JOBS[0].description, saveJob: false });
    expect(check.body.readiness.criticalChecks.find((c: { id: string }) => c.id === 'claims').passed).toBe(false);
    expect(check.body.readiness.ready).toBe(false);
    const ok = await request(app).post('/api/readiness/claims/confirm').set(auth()).send({ versionId: v.id, keys: [key] });
    expect(ok.body.version.document.provenance[key]).toBe('user-provided');
    const recheck = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id, description: DEMO_JOBS[0].description, saveJob: false });
    expect(recheck.body.readiness.criticalChecks.find((c: { id: string }) => c.id === 'claims').passed).toBe(true);
  });

  it('respects the student mode preference', async () => {
    const v = await createResume();
    await request(app).put('/api/me').set(auth()).send({ preferences: { studentMode: 'off' } });
    const off = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id, description: DEMO_JOBS[0].description, saveJob: false });
    expect(off.body.readiness.studentMode).toBe(false);
    const on = await request(app).post('/api/readiness/check').set(auth()).send({ versionId: v.id, description: DEMO_JOBS[0].description, saveJob: false, studentMode: 'on' });
    expect(on.body.readiness.studentMode).toBe(true);
  });

  it('aggregates career intelligence across saved jobs', async () => {
    await createResume();
    for (const j of DEMO_JOBS) await request(app).post('/api/jobs').set(auth()).send({ company: j.company, role: j.role, description: j.description });
    const r = await request(app).get('/api/career/intelligence').set(auth());
    expect(r.status).toBe(200);
    expect(r.body.intelligence.jobsAnalyzed).toBe(DEMO_JOBS.length);
    expect(r.body.intelligence.skills.length).toBeGreaterThan(3);
    expect(r.body.versionId).toBeTruthy();
    if (r.body.intelligence.opportunity) expect(r.body.intelligence.opportunity.advice).toMatch(/before claiming it as a skill/);
  });
});
