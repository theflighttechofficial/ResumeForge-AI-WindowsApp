/**
 * Golden tests: importing each fixture with AI off must give exactly the structured
 * result in its hand-written expected JSON (the original resume, plus five synthetic
 * layouts from fixtures/synthetic/generate.py).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseUpload } from '../src/parsing';
import { setupTestCore } from './helpers';
import { diffAgainst, goldenView } from './import/golden';

const fixtures = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures');
const dir = path.join(fixtures, 'import');
const synthetic = ['two-column-dates.pdf', 'company-dash-title.pdf', 'indented-no-bullets.pdf', 'tabs.docx', 'internships-section.pdf'];
const expected = JSON.parse(readFileSync(path.join(dir, 'golden-resume.expected.json'), 'utf8'));

describe('import golden file', () => {
  beforeAll(async () => {
    await setupTestCore();
  });

  it('golden-resume.pdf matches golden-resume.expected.json with AI off', async () => {
    const r = await parseUpload(readFileSync(path.join(dir, 'golden-resume.pdf')), 'golden-resume.pdf', { useAI: false });
    const diffs = diffAgainst(goldenView(r.document), expected);
    expect(diffs).toEqual([]);
  });

  for (const f of synthetic) {
    it(`synthetic/${f} matches its expected JSON with AI off`, async () => {
      const want = JSON.parse(readFileSync(path.join(fixtures, 'synthetic', f.replace(/\.(pdf|docx)$/, '.expected.json')), 'utf8'));
      const r = await parseUpload(readFileSync(path.join(fixtures, 'synthetic', f)), f, { useAI: false });
      expect(diffAgainst(goldenView(r.document), want)).toEqual([]);
      expect(r.fidelity).toMatchObject({ coverage: 1, unplacedLines: [], newWords: [] });
    });
  }
});
