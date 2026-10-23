import { beforeAll, describe, expect, it } from 'vitest';
import PDFDocument from 'pdfkit';
import { Document, Packer, Paragraph, Table, TableCell, TableRow, TextRun } from 'docx';
import { DEMO_RESUME, ResumeDocumentSchema } from '@resumeforge/shared';
import { parseUpload, detectFileType } from '../src/parsing';
import { renderResumePdf } from '../src/services/export/pdf';
import { renderResumeDocx } from '../src/services/export/docx';
import { validateGeneratedPdf } from '../src/services/export/validate';
import { setupTestCore } from './helpers';

beforeAll(async () => {
  await setupTestCore();
});

function pdfFrom(draw: (d: PDFKit.PDFDocument) => void): Promise<Buffer> {
  return new Promise((resolve) => {
    const d = new PDFDocument({ size: 'A4', margin: 40 });
    const chunks: Buffer[] = [];
    d.on('data', (c: Buffer) => chunks.push(c));
    d.on('end', () => resolve(Buffer.concat(chunks)));
    draw(d);
    d.end();
  });
}

// 1×1 transparent PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');

describe('PDF → structured resume', () => {
  it('round-trips a generated resume', async () => {
    for (const template of ['classic', 'modern', 'technical'] as const) {
      const doc = ResumeDocumentSchema.parse({ ...DEMO_RESUME, layout: { ...DEMO_RESUME.layout, template } });
      const pdf = await renderResumePdf(doc);
      const parsed = await parseUpload(pdf, 'resume.pdf', { useAI: false });
      expect(parsed.fileType).toBe('pdf');
      expect(parsed.document.personal.name).toBe('Alex Kumar');
      expect(parsed.document.personal.email).toBe('alex.kumar@example.com');
      expect(parsed.document.experience.length).toBe(2);
      expect(parsed.document.experience[0].bullets.length).toBe(5);
      expect(parsed.document.education.length).toBe(1);
      expect(parsed.document.skills.technical).toEqual(expect.arrayContaining(['Python', 'React']));
      expect(parsed.signals.multiColumn).toBe(false);
      expect(parsed.signals.images).toBe(0);
    }
  });

  it('detects two-column layouts and images', async () => {
    const pdf = await pdfFrom((d) => {
      d.image(PNG, 40, 40, { width: 40 });
      d.fontSize(18).text('Jamie Doe', 100, 40);
      for (let i = 0; i < 20; i++) {
        d.fontSize(10).text(`Left column skill line number ${i} with words`, 40, 120 + i * 18, { width: 200, lineBreak: false });
        d.text(`Right column experience bullet ${i} describing work done here`, 300, 120 + i * 18, { width: 260, lineBreak: false });
      }
    });
    const parsed = await parseUpload(pdf, 'two-col.pdf', { useAI: false });
    expect(parsed.signals.multiColumn).toBe(true);
    expect(parsed.signals.images).toBeGreaterThan(0);
  });

  it('rejects corrupted, empty and unsupported files', async () => {
    await expect(parseUpload(Buffer.from('%PDF-1.7 garbage'), 'bad.pdf', { useAI: false })).rejects.toMatchObject({ status: 422 });
    await expect(detectFileType(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'img.png')).rejects.toMatchObject({ status: 415 });
    await expect(detectFileType(Buffer.alloc(0), 'x.pdf')).rejects.toMatchObject({ status: 422 });
    const scanned = await pdfFrom((d) => d.image(PNG, 40, 40, { width: 500 }));
    await expect(parseUpload(scanned, 'scan.pdf', { useAI: false })).rejects.toMatchObject({ status: 422 });
  });
});

describe('DOCX → structured resume', () => {
  it('round-trips a generated DOCX', async () => {
    const buf = await renderResumeDocx(DEMO_RESUME);
    const parsed = await parseUpload(buf, 'resume.docx', { useAI: false });
    expect(parsed.fileType).toBe('docx');
    expect(parsed.document.personal.name).toBe('Alex Kumar');
    expect(parsed.document.experience.length).toBe(2);
    expect(parsed.document.projects.length).toBe(2);
    expect(parsed.signals.tables).toBe(0);
  });

  it('flags tables used for layout', async () => {
    const d = new Document({
      sections: [{
        children: [
          new Paragraph({ children: [new TextRun('Sam Lee')] }),
          new Paragraph({ children: [new TextRun('sam@example.com')] }),
          new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('SKILLS'), new Paragraph('Python, SQL, Tableau, Power BI, Excel, Statistics')] }), new TableCell({ children: [new Paragraph('EXPERIENCE'), new Paragraph('Data Engineer at Foo Analytics 2020 - 2022'), new Paragraph('Built nightly ETL pipelines in Python for the finance reporting team.')] })] })] }),
        ],
      }],
    });
    const parsed = await parseUpload(await Packer.toBuffer(d), 'table.docx', { useAI: false });
    expect(parsed.signals.tables).toBe(1);
  });
});

describe('TXT', () => {
  it('parses plain text', async () => {
    const txt = 'Jane Roe\njane@example.com | +1 555 123 4567\n\nEXPERIENCE\nData Analyst | Foo Inc | Jan 2022 - Present\n• Built SQL reports for 12 teams.\n\nSKILLS\nSQL, Python, Tableau\n';
    const parsed = await parseUpload(Buffer.from(txt), 'resume.txt', { useAI: false });
    expect(parsed.document.experience[0].company).toBe('Foo Inc');
    expect(parsed.document.skills.technical).toContain('SQL');
  });
});

describe('export validation', () => {
  it('validates the generated PDF like an ATS would', async () => {
    const pdf = await renderResumePdf(DEMO_RESUME);
    const v = await validateGeneratedPdf(pdf, DEMO_RESUME);
    expect(v.checks.filter((c) => !c.ok)).toEqual([]);
    expect(v.passed).toBe(true);
  });
  it('handles non-Latin characters safely', async () => {
    const doc = ResumeDocumentSchema.parse({ ...DEMO_RESUME, summary: 'Saved ₹2L annually 🚀 for the team — “quoted”.' });
    const pdf = await renderResumePdf(doc);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  });
});

describe('student sections', () => {
  it('parses internships, hackathons, open source, leadership and coursework headings', async () => {
    const text = [
      'Priya Raman',
      'priya@example.com | +91 90000 00000',
      '',
      'EDUCATION',
      'B.E. Computer Science, Example College, 2022 – 2026',
      'Relevant coursework: Data Structures, Operating Systems, DBMS',
      '',
      'INTERNSHIPS',
      'Data Science Intern, Acme Labs — May 2024 – Jul 2024',
      '- Built a churn model with scikit-learn.',
      '',
      'HACKATHONS',
      'CropCast — Smart India Hackathon 2024',
      '- Forecast crop prices from public data using Python.',
      '',
      'OPEN SOURCE CONTRIBUTIONS',
      'pandas',
      '- Fixed examples in the groupby documentation.',
      '',
      'LEADERSHIP',
      'Vice President, ACM Student Chapter — 2024 – Present',
      '- Organised weekly coding workshops.',
      '',
      'SKILLS',
      'Python, SQL, scikit-learn',
    ].join('\n');
    const parsed = await parseUpload(Buffer.from(text), 'resume.txt', { useAI: false });
    const d = parsed.document;
    expect(d.internships.length).toBe(1);
    expect(d.internships[0].bullets[0]).toMatch(/churn model/);
    expect(d.hackathons.length).toBe(1);
    expect(d.openSource.length).toBe(1);
    expect(d.leadership.length).toBe(1);
    expect(d.coursework).toEqual(expect.arrayContaining(['Data Structures', 'Operating Systems']));
    expect(d.experience.length).toBe(0);
  });
});
