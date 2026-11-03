import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_JOBS, DEMO_RESUME } from '@resumeforge/shared';
import type { createApp } from '../src/app';
import { applicationReminders } from '../src/services/toolkitService';
import { auth, setupTestCore } from './helpers';

const H = auth();
let app: ReturnType<typeof createApp>;
let vid: string;
let jobId: string;

beforeEach(async () => {
  // Ollama is not running: every tool must still answer from the resume alone
  ({ app } = await setupTestCore());
  vid = (await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME })).body.resume.id;
  jobId = (await request(app).post('/api/jobs').set(H).send({ company: DEMO_JOBS[0].company, role: DEMO_JOBS[0].role, description: DEMO_JOBS[0].description, status: 'saved' })).body.job.id;
});

describe('toolkit (offline)', () => {
  it('writes a cover letter from resume facts when the local AI is unavailable', async () => {
    const r = await request(app).post('/api/tools/cover-letter').set(H).send({ versionId: vid, jobId, hiringManager: 'Ms. Rao' });
    expect(r.status).toBe(200);
    expect(r.body.aiUsed).toBe(false);
    expect(r.body.greeting).toBe('Dear Ms. Rao,');
    expect(r.body.paragraphs.length).toBeGreaterThanOrEqual(3);
    expect(r.body.paragraphs[0]).toContain(DEMO_JOBS[0].company);
    expect(r.body.notice).toMatch(/composed from your resume/);
  });

  it('checks writing and offers safe fixes', async () => {
    const r = await request(app).post('/api/tools/writing-check').set(H).send({ versionId: vid });
    expect(r.status).toBe(200);
    expect(r.body.score).toBeGreaterThanOrEqual(0);
    expect(r.body.bulletCount).toBeGreaterThan(0);
    const weak = r.body.issues.find((i: { kind: string }) => i.kind === 'weak_opening');
    expect(weak?.fix).toBeTruthy();
  });

  it('builds interview questions from the resume and the job', async () => {
    const r = await request(app).post('/api/tools/interview-prep').set(H).send({ versionId: vid, jobId });
    const cats = new Set(r.body.questions.map((q: { category: string }) => q.category));
    expect(cats.has('Opening')).toBe(true);
    expect(cats.has('Experience')).toBe(true);
    expect(cats.has('Skills')).toBe(true);
  });

  it('rewrites a whole entry with before/after and applies only accepted, unchanged bullets', async () => {
    const itemId = DEMO_RESUME.experience[0].id;
    const r = await request(app).post('/api/tools/rewrite-section').set(H).send({ versionId: vid, itemId });
    expect(r.status).toBe(200);
    const changed = r.body.changes.filter((c: { changed: boolean }) => c.changed);
    expect(changed.length).toBeGreaterThan(0);
    const accepted = [
      { index: changed[0].index, expected: changed[0].original, value: changed[0].suggested },
      { index: 0, expected: 'stale text', value: 'Should not apply' },
    ];
    const a = await request(app).post('/api/tools/rewrite-section/apply').set(H).send({ versionId: vid, itemId, accepted });
    expect(a.body.applied).toBe(1);
    expect(a.body.resume.document.experience[0].bullets[changed[0].index]).toBe(changed[0].suggested);
  });

  it('derives application reminders', () => {
    const now = new Date('2026-10-20T10:00:00Z');
    const base = { company: 'Acme', role: 'Analyst', description: '', url: '', location: '', offer: '', notes: '', atsScore: null, intelligence: null, createdAt: '', updatedAt: '', interviewAt: null, appliedAt: null, resumeVersionId: null };
    const r = applicationReminders([
      { ...base, id: 'a', status: 'applied', appliedAt: '2026-10-05' },
      { ...base, id: 'b', status: 'interview', interviewAt: '2026-10-23T09:00:00Z' },
      { ...base, id: 'c', status: 'saved', description: 'x'.repeat(60) },
      { ...base, id: 'd', status: 'applied', appliedAt: '2026-10-18' },
    ], now);
    expect(r.map((x) => x.kind)).toEqual(['interview', 'follow_up', 'tailor']);
  });
});
