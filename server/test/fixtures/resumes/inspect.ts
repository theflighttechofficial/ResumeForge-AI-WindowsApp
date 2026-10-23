/** Debug helper: prints what the parser extracts from each fixture.  npx tsx test/fixtures/resumes/inspect.ts [name] */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUpload } from '../../../src/parsing';
import { extractPdf } from '../../../src/parsing/pdf';

const dir = path.dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];
for (const f of readdirSync(dir).filter((x) => /\.(pdf|docx)$/.test(x) && (!only || x.includes(only)))) {
  const buf = readFileSync(path.join(dir, f));
  console.log(`\n================ ${f}`);
  if (f.endsWith('.pdf') && process.argv.includes('--text')) console.log((await extractPdf(buf)).text);
  const r = await parseUpload(buf, f, { useAI: false });
  const d = r.document;
  console.log(JSON.stringify({
    personal: d.personal, summary: d.summary.slice(0, 80),
    experience: d.experience.map((e) => ({ role: e.role, company: e.company, loc: e.location, dates: `${e.startDate}|${e.endDate}`, bullets: e.bullets })),
    internships: d.internships.length,
    education: d.education.map((e) => ({ inst: e.institution, deg: e.degree, field: e.field, dates: `${e.startDate}|${e.endDate}`, gpa: e.gpa })),
    projects: d.projects.map((p) => ({ name: p.name, tech: p.technologies, desc: p.description, bullets: p.bullets.length })),
    skills: d.skills, certs: d.certifications.map((c) => c.name), ach: d.achievements.map((a) => a.text),
    multiColumn: r.signals.multiColumn, warnings: r.warnings,
  }, null, 1));
}
