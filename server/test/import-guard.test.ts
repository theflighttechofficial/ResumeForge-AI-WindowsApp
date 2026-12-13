/** Stage 5: the fidelity guard over every fixture (0 dropped tokens, 0 new words), plus its own checks. */
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { checkFidelity, importResume, type ImportKind } from '../src/import';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const fixtures = [
  path.join('import', 'golden-resume.pdf'),
  ...readdirSync(path.join(root, 'resumes')).filter((f) => /\.(pdf|docx)$/.test(f)).map((f) => path.join('resumes', f)),
  ...(() => {
    try {
      return readdirSync(path.join(root, 'synthetic')).filter((f) => /\.(pdf|docx|txt)$/.test(f)).map((f) => path.join('synthetic', f));
    } catch {
      return [];
    }
  })(),
];
const kindOf = (f: string): ImportKind => (f.endsWith('.pdf') ? 'pdf' : f.endsWith('.docx') ? 'docx' : 'txt');

describe('fidelity guard over every fixture', () => {
  for (const f of fixtures) {
    it(`${f}: every token placed, no new words`, async () => {
      const r = await importResume(readFileSync(path.join(root, f)), kindOf(f));
      expect(r.fidelity.dropped).toEqual([]);
      expect(r.fidelity.unplacedLines).toEqual([]);
      expect(r.fidelity.newWords).toEqual([]);
      expect(r.fidelity.coverage).toBe(1);
      expect(r.fidelity.sourceTokens).toBeGreaterThan(100);
    }, 30_000);
  }
});

describe('fidelity guard catches loss and rewrites', () => {
  it('reports a dropped bullet as unplaced text', async () => {
    const r = await importResume(readFileSync(path.join(root, 'import', 'golden-resume.pdf')), 'pdf');
    const doc = structuredClone(r.document);
    const lost = doc.experience[0].bullets.pop()!;
    const rep = checkFidelity(r.extracted.lines, r.headingLines, doc, r.consumedLabels);
    expect(rep.coverage).toBeLessThan(1);
    expect(rep.dropped.length).toBeGreaterThan(0);
    // the source line that started the lost bullet is listed
    expect(rep.unplacedLines.some((l) => lost.startsWith(l.replace(/^[•●▪◦‣\-*–]\s*/, '').slice(0, 20)))).toBe(true);
  }, 30_000);

  it('reports words the source never had', async () => {
    const r = await importResume(readFileSync(path.join(root, 'import', 'golden-resume.pdf')), 'pdf');
    const doc = structuredClone(r.document);
    doc.summary = `${doc.summary} Spearheaded synergistic initiatives.`;
    const rep = checkFidelity(r.extracted.lines, r.headingLines, doc, r.consumedLabels);
    expect(rep.newWords).toEqual(expect.arrayContaining(['spearheaded', 'synergistic', 'initiatives']));
  }, 30_000);
});
