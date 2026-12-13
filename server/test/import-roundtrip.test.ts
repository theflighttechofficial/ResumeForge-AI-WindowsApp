/**
 * Round trip: import a resume, export it as PDF, import the export again and compare.
 * Also checks that an export never runs longer than the file it was imported from.
 */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TEMPLATE_IDS, type ResumeDocument } from '@resumeforge/shared';
import { importResume } from '../src/import';
import { exportPageCount, renderResumePdf } from '../src/services/export/pdf';
import { extractPdfLines } from '../src/import/extract/pdf';
import { diffAgainst, goldenView } from './import/golden';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const read = (...p: string[]) => readFileSync(path.join(root, ...p));
const expected = JSON.parse(read('import', 'golden-resume.expected.json').toString('utf8'));
const pagesOf = async (pdf: Buffer) => (await extractPdfLines(pdf)).pages;

/** The parts of a document a round trip must keep, without ids. */
function shape(d: ResumeDocument) {
  const strip = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(strip);
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'id' && k !== 'layout' && k !== 'provenance').map(([k, x]) => [k, strip(x)]));
    return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : v;
  };
  return strip(goldenView(d));
}

describe('round trip through the default template', () => {
  it('golden-resume.pdf: import, export, re-import gives the expected JSON', async () => {
    const first = await importResume(read('import', 'golden-resume.pdf'), 'pdf');
    expect(first.document.layout.targetPages).toBe(1);
    const pdf = await renderResumePdf(first.document);
    expect(await pagesOf(pdf)).toBe(1);
    const again = await importResume(pdf, 'pdf');
    expect(diffAgainst(goldenView(again.document), expected)).toEqual([]);
    expect(again.fidelity.newWords).toEqual([]);
    expect(again.fidelity.unplacedLines).toEqual([]);
  }, 60_000);
});

describe('export length', () => {
  it('a one-page import stays one page in every template', async () => {
    const first = await importResume(read('import', 'golden-resume.pdf'), 'pdf');
    for (const template of TEMPLATE_IDS) {
      const doc = { ...first.document, layout: { ...first.document.layout, template } };
      expect(await pagesOf(await renderResumePdf(doc)), template).toBe(1);
    }
  }, 120_000);

  it('documents without a target page count keep the template spacing', async () => {
    const first = await importResume(read('import', 'golden-resume.pdf'), 'pdf');
    const doc = { ...first.document, layout: { ...first.document.layout, targetPages: null } };
    expect(await pagesOf(await renderResumePdf(doc))).toBe(await exportPageCount(doc));
  }, 60_000);
});

describe('round trip over the corpus', () => {
  const files = ['resumes', 'synthetic'].flatMap((d) => readdirSync(path.join(root, d)).filter((f) => f.endsWith('.pdf')).map((f) => [d, f] as const));
  for (const [d, f] of files) {
    it(`${d}/${f}: the re-imported export matches the first import`, async () => {
      const first = await importResume(read(d, f), 'pdf');
      const pdf = await renderResumePdf(first.document);
      expect(await pagesOf(pdf)).toBeLessThanOrEqual(first.extracted.pages);
      const again = await importResume(pdf, 'pdf');
      expect(diffAgainst(shape(again.document), shape(first.document))).toEqual([]);
    }, 60_000);
  }
});
