/**
 * Golden test: importing the golden resume PDF with AI off must give exactly the
 * structured result in golden-resume.expected.json.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { parseUpload } from '../src/parsing';
import { setupTestCore } from './helpers';
import { diffAgainst, goldenView } from './import/golden';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'import');
const expected = JSON.parse(readFileSync(path.join(dir, 'golden-resume.expected.json'), 'utf8'));

describe('import golden file', () => {
  beforeAll(async () => {
    await setupTestCore();
  });

  // Phase 1: reproduces the import bugs. The current pipeline does not match the golden file.
  it.fails('golden-resume.pdf matches golden-resume.expected.json with AI off', async () => {
    const r = await parseUpload(readFileSync(path.join(dir, 'golden-resume.pdf')), 'golden-resume.pdf', { useAI: false });
    const diffs = diffAgainst(goldenView(r.document), expected);
    expect(diffs).toEqual([]);
  });
});
