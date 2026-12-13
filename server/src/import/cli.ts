/**
 * Debug CLI for the deterministic importer (no AI, no UI):
 *
 *   npm run parse -- path/to/resume.pdf [--json] [--lines]
 *
 * Prints the parsed model, the fields below 0.8 confidence and the coverage report.
 * --json prints one JSON object instead of a readable summary; --lines adds the
 * extracted lines (left text | right-column text).
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { importResume, type ImportKind } from './index';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
if (!file) {
  console.error('usage: npm run parse -- path/to/resume.(pdf|docx|txt) [--json] [--lines]');
  process.exit(2);
}
const ext = path.extname(file).toLowerCase();
const kind: ImportKind = ext === '.pdf' ? 'pdf' : ext === '.docx' ? 'docx' : 'txt';
const r = await importResume(readFileSync(file), kind);
const strip = (k: string, v: unknown) => (k === 'id' || k === 'provenance' ? undefined : v);
const lowConfidence = r.confidence.filter((c) => c.confidence < 0.8);
const coverage = {
  sourceTokens: r.fidelity.sourceTokens,
  placedTokens: r.fidelity.placedTokens,
  coverage: Math.round(r.fidelity.coverage * 10000) / 100,
  dropped: r.fidelity.dropped,
  unplacedLines: r.fidelity.unplacedLines,
  newWords: r.fidelity.newWords,
};
const lines = r.extracted.lines.map((l) => ({ page: l.page, bullet: l.startsWithBulletGlyph, bold: l.bold, italic: l.italic, x: Math.round(l.x), left: l.leftText, right: l.rightParts }));

if (args.includes('--json')) {
  console.log(JSON.stringify({ document: r.document, sections: r.sectionKinds, lowConfidence, coverage, notes: r.notes, ...(args.includes('--lines') ? { lines } : {}) }, strip, 2));
} else {
  if (args.includes('--lines')) for (const l of lines) console.log(`${l.bullet ? '•' : ' '} ${l.bold ? 'B' : '-'}${l.italic ? 'I' : '-'} ${l.left}${l.right.length ? `  ||  ${l.right.join(' ¦ ')}` : ''}`);
  console.log(JSON.stringify(r.document, (k, v) => (k === 'layout' ? undefined : strip(k, v)), 2));
  console.log(`\nSections: ${r.sectionKinds.join(', ')}`);
  console.log(`Coverage: ${coverage.placedTokens}/${coverage.sourceTokens} tokens (${coverage.coverage}%), new words: ${coverage.newWords.length}`);
  if (coverage.unplacedLines.length) console.log(`Unplaced text:\n  ${coverage.unplacedLines.join('\n  ')}`);
  if (coverage.newWords.length) console.log(`New words: ${coverage.newWords.join(', ')}`);
  if (lowConfidence.length) console.log(`Below 0.8 confidence:\n  ${lowConfidence.map((c) => `${c.path} = "${c.value}" (${c.confidence}: ${c.reason})`).join('\n  ')}`);
}
process.exit(0);
