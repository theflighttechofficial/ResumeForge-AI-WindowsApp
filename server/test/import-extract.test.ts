/** Stage 1 (layout-aware extraction) and stage 2 (sections, header block) of the importer. */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { extractDocxLines } from '../src/import/extract/docx';
import { extractPdfLines } from '../src/import/extract/pdf';
import { extractTxtLines } from '../src/import/extract/txt';
import { classifyContact, displayTitle, headingKind, parseHeader, splitContact, splitSections } from '../src/import/sections';
import { isBulletGlyph, normalizeHeading, normalizeItemText, stripBulletGlyph } from '../src/import/text';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (...p: string[]) => readFileSync(path.join(root, ...p));

describe('heading normalisation', () => {
  it('squeezes letter-spaced and stray-spaced headings', () => {
    expect(normalizeHeading('EXP ERIENC E')).toBe('EXPERIENCE');
    expect(normalizeHeading('ACHIEVEM ENTS')).toBe('ACHIEVEMENTS');
    expect(normalizeHeading('E X P E R I E N C E')).toBe('EXPERIENCE');
    expect(normalizeHeading('Work  Experience:')).toBe('WORKEXPERIENCE');
    expect(normalizeHeading('Awards & Honors')).toBe('AWARDSANDHONORS');
  });
  it('maps synonyms to sections', () => {
    expect(headingKind('EXP ERIENC E')).toBe('experience');
    expect(headingKind('ACHIEVEM ENTS')).toBe('achievements');
    expect(headingKind('Professional Summary')).toBe('summary');
    expect(headingKind('Core Competencies')).toBe('skills');
    expect(headingKind('Licenses & Certifications')).toBe('certifications');
    expect(headingKind('Internships')).toBe('internships');
    expect(headingKind('Research Experience')).toBe('research');
    expect(headingKind('Publications')).toBe('research');
    expect(headingKind('Honors')).toBe('achievements');
    expect(headingKind('Academics')).toBe('education');
    expect(headingKind('Volunteering')).toBe('volunteering');
    expect(headingKind('Languages')).toBe('custom');
    expect(headingKind('Extracurriculars')).toBe('custom');
    expect(headingKind('Harbourline & Sons')).toBeNull();
  });
  it('shows letter-spaced titles squeezed, other titles as written', () => {
    expect(displayTitle('E X P E R I E N C E')).toBe('EXPERIENCE');
    expect(displayTitle('EXP ERIENC E')).toBe('EXPERIENCE');
    expect(displayTitle('Work Experience')).toBe('Work Experience');
  });
});

describe('bullet glyphs', () => {
  it('recognises common glyphs, Symbol-font private-use glyphs and spaced dashes', () => {
    for (const g of ['•', '●', '▪', '◦', '‣', '', '', '']) expect(isBulletGlyph(g)).toBe(true);
    expect(stripBulletGlyph(' Built a model')).toEqual({ glyph: '', rest: 'Built a model' });
    expect(stripBulletGlyph('– Led a team')?.rest).toBe('Led a team');
    expect(stripBulletGlyph('- Led a team')?.rest).toBe('Led a team');
    expect(stripBulletGlyph('* Led a team')?.rest).toBe('Led a team');
    expect(stripBulletGlyph('-5% churn')).toBeNull();
    expect(stripBulletGlyph('2024 - 2025')).toBeNull();
    expect(stripBulletGlyph('Built a model')).toBeNull();
  });
  it('maps private-use bullets to • and keeps everything else', () => {
    expect(normalizeItemText('')).toBe('•');
    expect(normalizeItemText('GPT-4o-mini')).toBe('GPT-4o-mini');
  });
});

describe('contact parsing', () => {
  it('splits on separators and recognises each part', () => {
    expect(splitContact('+91 98765 43210  |  a.b@example.com  |  linkedin.com/in/x-y  |  github.com/x')).toEqual(['+91 98765 43210', 'a.b@example.com', 'linkedin.com/in/x-y', 'github.com/x']);
    expect(classifyContact('linkedin.com/in/nila-raghavan-7a1b2c3d4')).toEqual({ kind: 'linkedin', value: 'linkedin.com/in/nila-raghavan-7a1b2c3d4' });
    expect(classifyContact('Email: a@b.co').kind).toBe('email');
    expect(classifyContact('Chennai, India').kind).toBe('location');
    expect(classifyContact('Data Analyst').kind).toBe('other');
    expect(splitContact('a@b.com +91 98400 12345 Chennai, India')).toEqual(['a@b.com', '+91 98400 12345', 'Chennai, India']);
  });
});

describe('PDF extraction of the golden resume', () => {
  it('keeps right-column text apart and flags bullets', async () => {
    const { lines } = await extractPdfLines(read('import', 'golden-resume.pdf'));
    const find = (s: string) => lines.find((l) => l.leftText.startsWith(s))!;
    expect(find('Harbourline & Sons').rightText).toBe('May 2026 - Jul 2026');
    expect(find('Harbourline & Sons').leftText).toBe('Harbourline & Sons Construction | Data Analyst Intern, Data Analytics Department');
    expect(find('Project: Automated').rightText).toBe('Madurai');
    expect(find('Bluefern').rightText).toBe('May 2025 - Jul 2025');
    expect(find('SkyQueue').rightText).toBe('skyqueue-demo.netlify.app');
    expect(find('LeafScript').rightText).toBe('Personal project, 2026');
    expect(find('B.Tech').rightText).toBe('2024 - 2028 (expected)');
    expect(find('TAB-ABSTAIN').rightText).toBe('Submitted in ICDSA 27');
    expect(find('Bluefern').leadBold).toBe(true);
    expect(find('Bluefern').startsWithBulletGlyph).toBe(false);
    expect(find('Rebuilt the company site').startsWithBulletGlyph).toBe(true);
    expect(find('arounds, diversions.').startsWithBulletGlyph).toBe(false);
    expect(find('Python, DuckDB').italic).toBe(true);
    // pdf.js splits words into pieces ("re" + "constructed"): they are joined without a space
    expect(lines.some((l) => l.leftText.includes('reconstructed 15,200 flights'))).toBe(true);
    expect(lines.some((l) => l.leftText.includes('Pvt. Ltd.'))).toBe(true);
  });

  it('finds every section in source order, including letter-spaced headings', async () => {
    const { lines } = await extractPdfLines(read('import', 'golden-resume.pdf'));
    const { header, sections } = splitSections(lines);
    expect(sections.map((s) => s.kind)).toEqual(['summary', 'education', 'experience', 'projects', 'research', 'skills', 'certifications', 'achievements']);
    expect(sections.find((s) => s.kind === 'experience')!.title).toBe('EXPERIENCE');
    const h = parseHeader(header);
    expect(h).toMatchObject({
      name: 'K. NILA RAGHAVAN',
      headline: 'Data Analyst | SQL, Python, Statistics, Data Pipelines, Dashboards',
      phone: '+91 98765 43210',
      email: 'nila.raghavan@example.com',
      linkedin: 'linkedin.com/in/nila-raghavan-7a1b2c3d4',
      github: 'github.com/nila-raghavan-demo',
    });
    expect(h.extra).toEqual([]);
  });
});

describe('extraction of other layouts', () => {
  const cases: Array<[string, string[]]> = [
    ['latex-jake.pdf', ['education', 'experience', 'projects', 'skills', 'certifications']],
    ['latex-two-column.pdf', ['contact', 'skills', 'education', 'certifications', 'summary', 'experience', 'projects', 'achievements']],
    ['latex-two-page.pdf', ['summary', 'experience', 'projects', 'education', 'skills']],
    ['word-tabs.docx', ['summary', 'experience', 'projects', 'education', 'skills', 'certifications', 'achievements']],
    ['word-table.docx', ['experience', 'education', 'projects', 'skills']],
    ['gdocs-style.docx', ['education', 'experience', 'projects', 'skills']],
    ['canva-sidebar.pdf', ['contact', 'skills', 'education', 'summary', 'experience', 'projects', 'certifications']],
    ['right-sidebar.pdf', ['experience', 'projects', 'contact', 'education', 'skills', 'certifications']],
  ];
  for (const [file, kinds] of cases) {
    it(`${file}: sections and contact`, async () => {
      const buf = read('resumes', file);
      const { lines } = file.endsWith('.pdf') ? await extractPdfLines(buf) : await extractDocxLines(buf);
      const { header, sections } = splitSections(lines);
      expect(sections.map((s) => s.kind)).toEqual(kinds);
      const h = parseHeader(header, sections.filter((s) => s.kind === 'contact').flatMap((s) => s.lines));
      expect(h.name.toLowerCase()).toBe('priya raman');
      expect(h.email).toBe('priya.raman@example.com');
      expect(h.phone.replace(/\D/g, '')).toBe('919840012345');
    });
  }

  it('DOCX: tabs are column breaks and list paragraphs are bullets', async () => {
    const { lines } = await extractDocxLines(read('resumes', 'word-tabs.docx'));
    const role = lines.find((l) => l.leftText === 'Data Science Intern')!;
    expect(role.rightText).toMatch(/May 2025 – Jul 2025/);
    expect(role.bold).toBe(true);
    expect(lines.find((l) => l.leftText.startsWith('Built a customer churn'))!.startsWithBulletGlyph).toBe(true);
  });

  it('TXT: plain lines, glyph bullets and wide gaps as column breaks', () => {
    const { lines } = extractTxtLines('Jane Doe\nEXPERIENCE\nAcme Corp     Jan 2024 – Present\n• Built things\n');
    expect(lines.map((l) => l.leftText)).toEqual(['Jane Doe', 'EXPERIENCE', 'Acme Corp', 'Built things']);
    expect(lines[2].rightText).toBe('Jan 2024 – Present');
    expect(lines[3].startsWithBulletGlyph).toBe(true);
    expect(splitSections(lines).sections.map((s) => s.kind)).toEqual(['experience']);
  });
});
