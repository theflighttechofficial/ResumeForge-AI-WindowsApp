/**
 * Real-world layout corpus: the same fictional person rendered as a LaTeX "Jake's
 * Resume", a two-column LaTeX resume, Word files (tab stops + Symbol-font bullets,
 * tables), a Google-Docs style document, a Canva-style sidebar with letter-spaced
 * headings, and a two-page resume with running headers/footers.
 * (Regenerate the files with test/fixtures/resumes/generate.py.)
 *
 * Every layout must yield the same structured resume — nothing jumbled between
 * sections or entries.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import type { ResumeDocument } from '@resumeforge/shared';
import { parseUpload } from '../src/parsing';
import { setupTestCore } from './helpers';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'resumes');

const EXP = [
  { company: 'Acme Analytics Pvt Ltd', role: 'Data Science Intern', start: 'May 2025', end: 'Jul 2025', first: 'Built a customer churn prediction model', bullets: 3 },
  { company: 'Zeta Systems', role: 'Software Engineering Intern', start: 'Dec 2024', end: 'Feb 2025', first: 'Developed REST APIs in Node.js', bullets: 2 },
];
const PROJECTS = ['ResumeLens', 'CropCast'];
const SKILLS = ['Python', 'SQL', 'JavaScript', 'Java', 'React', 'FastAPI', 'Node.js', 'scikit-learn', 'Git', 'Docker', 'Power BI', 'PostgreSQL'];

interface Case {
  file: string;
  /** extra bullets in the first job (two-page variant) */
  firstJobBullets?: number;
  hasProjects?: boolean;
  hasCert?: boolean;
  hasLinkedin?: boolean;
  hasSummary?: boolean;
  location?: boolean;
}

const CASES: Case[] = [
  { file: 'latex-jake.pdf', hasProjects: true, hasCert: true, hasLinkedin: true },
  { file: 'latex-two-column.pdf', hasProjects: true, hasCert: true, hasLinkedin: true, hasSummary: true, location: true },
  { file: 'latex-two-page.pdf', hasProjects: true, firstJobBullets: 7, hasLinkedin: true, hasSummary: true, location: true },
  { file: 'word-tabs.pdf', hasProjects: true, hasCert: true, hasLinkedin: true, hasSummary: true, location: true },
  { file: 'word-tabs.docx', hasProjects: true, hasCert: true, hasLinkedin: true, hasSummary: true, location: true },
  { file: 'word-table.pdf', hasProjects: true, location: true },
  { file: 'word-table.docx', hasProjects: true, location: true },
  { file: 'gdocs-style.pdf', hasProjects: true, location: true },
  { file: 'gdocs-style.docx', hasProjects: true, location: true },
  { file: 'canva-sidebar.pdf', hasProjects: true, hasCert: true, hasSummary: true, location: true },
  { file: 'right-sidebar.pdf', hasProjects: true, hasCert: true, hasLinkedin: true, location: true },
];

const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/[–—]/g, '-').trim().toLowerCase();

/** Collects every mismatch so a failure explains exactly what went wrong. */
function check(d: ResumeDocument, c: Case): string[] {
  const errs: string[] = [];
  const eq = (label: string, got: string, want: string) => { if (norm(got) !== norm(want)) errs.push(`${label}: got "${got}", want "${want}"`); };
  eq('name', d.personal.name, 'Priya Raman');
  eq('email', d.personal.email, 'priya.raman@example.com');
  if (d.personal.phone.replace(/\D/g, '') !== '919840012345') errs.push(`phone: got "${d.personal.phone}"`);
  if (!/github\.com\/priya-raman-demo$/.test(d.personal.github) && c.file !== 'gdocs-style.pdf' && c.file !== 'gdocs-style.docx') errs.push(`github: got "${d.personal.github}"`);
  if (c.hasLinkedin && !/linkedin\.com\/in\/priya-raman-demo$/.test(d.personal.linkedin)) errs.push(`linkedin: got "${d.personal.linkedin}"`);
  if (c.location) eq('location', d.personal.location, 'Chennai, India');
  if (c.hasSummary && !/final-year computer science student/i.test(d.summary)) errs.push(`summary: got "${d.summary.slice(0, 80)}"`);

  const jobs = [...d.experience, ...d.internships];
  if (jobs.length !== 2) errs.push(`experience entries: got ${jobs.length} (${jobs.map((j) => `${j.role}@${j.company}`).join('; ')})`);
  EXP.forEach((want, i) => {
    const got = jobs.find((j) => norm(j.company).includes(norm(want.company)) || norm(j.role) === norm(want.role));
    if (!got) { errs.push(`job ${i + 1} (${want.company}) missing`); return; }
    eq(`job ${i + 1} company`, got.company, want.company);
    eq(`job ${i + 1} role`, got.role, want.role);
    eq(`job ${i + 1} start`, got.startDate, want.start);
    eq(`job ${i + 1} end`, got.endDate, want.end);
    const nb = i === 0 && c.firstJobBullets ? c.firstJobBullets : want.bullets;
    if (got.bullets.length !== nb) errs.push(`job ${i + 1} bullets: got ${got.bullets.length}, want ${nb}: ${JSON.stringify(got.bullets)}`);
    if (!got.bullets[0]?.startsWith(want.first)) errs.push(`job ${i + 1} first bullet: "${got.bullets[0]}"`);
    // no bullet may be cut in half or contain another section's text
    for (const b of got.bullets) {
      if (!/[.%]$/.test(b.trim())) errs.push(`job ${i + 1} bullet not complete: "${b}"`);
      if (/projects|education|skills|resumelens|cropcast/i.test(b)) errs.push(`job ${i + 1} bullet mixed with another section: "${b}"`);
    }
  });

  if (d.education.length !== 1) errs.push(`education entries: ${d.education.length} ${JSON.stringify(d.education.map((e) => [e.institution, e.degree]))}`);
  const ed = d.education[0];
  if (ed) {
    if (!/SRM Institute of Science and Tech/i.test(ed.institution)) errs.push(`institution: "${ed.institution}"`);
    if (!/B\.?Tech/i.test(ed.degree)) errs.push(`degree: "${ed.degree}"`);
    if (ed.gpa.replace(/\s/g, '') !== '8.7/10') errs.push(`gpa: "${ed.gpa}"`);
    if (/cgpa|;|\|/i.test(`${ed.degree} ${ed.field}`)) errs.push(`degree/field contains leftovers: "${ed.degree}" / "${ed.field}"`);
    if (ed.endDate !== '2026') errs.push(`education end: "${ed.endDate}"`);
  }

  if (c.hasProjects) {
    const names = d.projects.map((p) => p.name);
    if (JSON.stringify(names) !== JSON.stringify(PROJECTS)) errs.push(`projects: ${JSON.stringify(names)}`);
    const rl = d.projects.find((p) => p.name === 'ResumeLens');
    if (rl && rl.bullets.length !== 2) errs.push(`ResumeLens bullets: ${JSON.stringify(rl.bullets)}`);
    if (rl && !['Python', 'FastAPI', 'React'].every((t) => rl.technologies.includes(t))) errs.push(`ResumeLens tech: ${JSON.stringify(rl.technologies)}`);
  }

  const skills = [...d.skills.technical, ...d.skills.tools, ...d.skills.softSkills];
  const missing = SKILLS.filter((s) => !skills.includes(s));
  if (missing.length) errs.push(`skills missing: ${missing.join(', ')} (got ${JSON.stringify(skills)})`);
  const junk = skills.filter((s) => !SKILLS.includes(s));
  if (junk.length) errs.push(`unexpected skills: ${JSON.stringify(junk)}`);
  if (c.hasCert && !d.certifications.some((x) => /AWS Certified Cloud Practitioner/.test(x.name))) errs.push(`certifications: ${JSON.stringify(d.certifications.map((x) => x.name))}`);
  return errs;
}

describe('resume layout corpus', () => {
  beforeAll(async () => {
    await setupTestCore();
  });
  for (const c of CASES) {
    it(`parses ${c.file} without mixing sections`, async () => {
      const r = await parseUpload(readFileSync(path.join(dir, c.file)), c.file, { useAI: false });
      expect(check(r.document, c)).toEqual([]);
      expect(r.quality.issues.filter((i) => !/Multi-column/.test(i))).toEqual([]);
      expect(r.parsedBy).toBe('rules');
    });
  }

  it('flags the multi-column layouts but not single-column ones', async () => {
    const sig = async (f: string) => (await parseUpload(readFileSync(path.join(dir, f)), f, { useAI: false })).signals;
    expect((await sig('latex-two-column.pdf')).multiColumn).toBe(true);
    expect((await sig('canva-sidebar.pdf')).multiColumn).toBe(true);
    expect((await sig('latex-jake.pdf')).multiColumn).toBe(false);
    expect((await sig('word-tabs.pdf')).multiColumn).toBe(false);
    expect((await sig('word-table.docx')).tables).toBeGreaterThan(0);
  });
});
