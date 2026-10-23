import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_RESUME, ResumeDocumentSchema } from '@resumeforge/shared';
import { initAI } from '../src/ai/aiService';
import { createApp } from '../src/app';
import { dataPaths, resetConfigForTests } from '../src/config/env';
import { closeStorage, getDatabase, getRepo, initStorage } from '../src/core/storage';
import { auth, cpuOnlyRunner, TEST_TOKEN } from './helpers';

const H = auth();
const dirs: string[] = [];

afterEach(() => {
  closeStorage();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

async function openAt(dir: string) {
  closeStorage();
  resetConfigForTests({ token: TEST_TOKEN, dataDir: dir, ollamaUrl: 'http://127.0.0.1:9' });
  await initStorage();
  initAI(() => getRepo(), cpuOnlyRunner);
  return createApp();
}

/** A resume that uses every section the builder offers. */
const FULL = ResumeDocumentSchema.parse({
  ...DEMO_RESUME,
  internships: [{ id: 'int_1', company: 'Acme Labs', role: 'Data Science Intern', location: 'Remote', startDate: 'May 2024', endDate: 'Jul 2024', current: false, bullets: ['Built a churn model with scikit-learn.'] }],
  research: [{ id: 'res_1', company: 'IIT Madras', role: 'Research Assistant', location: 'Chennai', startDate: '2024', endDate: '2025', current: false, bullets: ['Evaluated transformer models on Tamil text.'] }],
  leadership: [{ id: 'lead_1', company: 'ACM Student Chapter', role: 'Vice President', location: '', startDate: '2024', endDate: '', current: true, bullets: ['Organised weekly coding workshops.'] }],
  hackathons: [{ id: 'hack_1', name: 'CropCast', description: 'Crop-price forecasting tool', technologies: ['Python', 'Prophet'], link: '', bullets: ['Forecast prices from public mandi data.'], event: 'Smart India Hackathon', date: '2024', result: 'Finalist' }],
  openSource: [{ id: 'os_1', name: 'pandas', description: 'Documentation fixes', technologies: ['Python'], link: 'https://github.com/pandas-dev/pandas', bullets: ['Fixed examples in the groupby docs.'] }],
  coursework: ['Data Structures', 'Operating Systems', 'Database Systems'],
  publications: [{ id: 'pub_1', title: 'Tamil sentiment analysis', venue: 'Student Workshop', authors: 'A. Kumar', date: '2025', url: '' }],
  volunteering: [{ id: 'vol_1', organization: 'Teach for Chennai', role: 'Tutor', startDate: '2023', endDate: '2024', bullets: ['Taught maths to grade 8 students.'] }],
  layout: { template: 'technical', paper: 'LETTER', margins: 'narrow', font: 'serif', hiddenSections: ['publications'] },
  provenance: { 'experience:exp_xyz:bullets:0': 'user-provided' },
});

describe('SQLite storage', () => {
  it('stores every resume section in tables and survives a restart', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rf-store-'));
    dirs.push(dir);
    let app = await openAt(dir);
    const created = await request(app).post('/api/resumes').set(H).send({ title: 'Full', document: FULL });
    expect(created.status).toBe(201);
    const id = created.body.resume.id;
    await request(app).post('/api/jobs').set(H).send({ company: 'Nimbus', role: 'ML Engineer', description: '', status: 'interview', interviewAt: '2026-10-12', offer: '' });

    // the document lives in normalised tables, not one JSON blob
    const db = getDatabase();
    expect(db.get<{ n: number }>("SELECT count(*) AS n FROM experiences WHERE section = 'internships'")?.n).toBe(1);
    expect(db.get<{ n: number }>("SELECT count(*) AS n FROM projects WHERE section = 'hackathons'")?.n).toBe(1);
    expect(db.get<{ n: number }>("SELECT count(*) AS n FROM skills WHERE category = 'coursework'")?.n).toBe(3);
    expect(db.get<{ n: number }>('SELECT count(*) AS n FROM applications')?.n).toBe(1);

    closeStorage();
    expect(existsSync(dataPaths().db)).toBe(true);
    app = await openAt(dir);
    const back = await request(app).get(`/api/resumes/${id}`).set(H);
    expect(back.status).toBe(200);
    expect(back.body.resume.document).toEqual(FULL);
    const jobs = await request(app).get('/api/jobs').set(H);
    expect(jobs.body.jobs[0]).toMatchObject({ status: 'interview', interviewAt: '2026-10-12' });
  });

  it('keeps the database in the data folder layout and recovers from a corrupted file', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rf-store-'));
    dirs.push(dir);
    let app = await openAt(dir);
    await request(app).post('/api/resumes').set(H).send({ title: 'R', document: DEMO_RESUME });
    closeStorage();
    const p = dataPaths();
    expect(p.db).toBe(path.join(dir, 'data', 'database.sqlite'));
    expect(existsSync(`${p.db}.bak`) || existsSync(p.db)).toBe(true);

    writeFileSync(p.db, 'this is not a database');
    app = await openAt(dir);
    expect((await request(app).get('/api/resumes').set(H)).status).toBe(200);
    expect(readdirSync(path.dirname(p.db)).some((f) => f.includes('.corrupt-'))).toBe(true);
  });

  it('delete-all removes stored uploads and exports too', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rf-store-'));
    dirs.push(dir);
    const app = await openAt(dir);
    const p = dataPaths();
    await request(app).post('/api/resumes/upload').set(H).attach('file', Buffer.from('Alex Kumar\nalex@example.com\n\nEXPERIENCE\nIntern, Acme — 2024\n- Built things with Python.\n'), { filename: 'resume.txt', contentType: 'text/plain' });
    writeFileSync(path.join(p.exports, 'old.pdf'), 'x');
    expect((await request(app).get('/api/privacy').set(H)).body.storage.exportFiles).toBe(1);
    expect((await request(app).delete('/api/me/data').set(H).send({ confirm: 'DELETE' })).status).toBe(204);
    expect(readdirSync(p.exports)).toEqual([]);
    expect(existsSync(p.resumes) ? readdirSync(p.resumes) : []).toEqual([]);
  });

  it('never resolves stored file names outside the data folder', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'rf-store-'));
    dirs.push(dir);
    await openAt(dir);
    const repo = getRepo();
    const resolved = repo['filePath']('../../../etc/passwd');
    expect(resolved.startsWith(dataPaths().resumes)).toBe(true);
  });
});
