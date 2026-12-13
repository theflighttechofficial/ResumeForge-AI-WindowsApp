import { normalizeItemText, stripBulletGlyph } from '../text';
import type { ExtractedDoc, Line } from '../types';
import { finishLines } from './pdf';

const CHAR_W = 5;

/**
 * Plain text -> Line[]. One line per text line. A tab or a run of 3+ spaces inside a
 * line is a column break (text after it is right-column text). Leading spaces give the
 * indent. There is no style information, so bold / italic are always false.
 */
export function extractTxtLines(input: string): ExtractedDoc {
  const lines: Line[] = [];
  let y = 0;
  for (const rawLine of input.replace(/\r\n?/g, '\n').split('\n')) {
    y += 12;
    const raw = normalizeItemText(rawLine.replace(/\t/g, '    '));
    if (!raw.trim()) continue;
    const lead = raw.length - raw.trimStart().length;
    const cells = raw.trim().split(/\s{3,}/);
    let leftText = cells[0];
    const rightParts = cells.slice(1).map((c) => c.trim()).filter(Boolean);
    const stripped = stripBulletGlyph(leftText);
    if (stripped) leftText = stripped.rest;
    const x = (lead + (stripped ? 2 : 0)) * CHAR_W;
    lines.push({
      text: [leftText, ...rightParts].join('   '),
      leftText,
      rightText: rightParts.join(' '),
      rightParts,
      runs: [{ text: leftText, bold: false, italic: false }],
      x,
      glyphX: stripped ? lead * CHAR_W : null,
      y,
      fontSize: 10,
      bold: false,
      leadBold: false,
      italic: false,
      page: 1,
      startsWithBulletGlyph: Boolean(stripped),
      indent: 0,
      block: 1,
      gapAbove: Infinity,
      hardBreak: false,
      headingStyle: false,
      x1: x + leftText.length * CHAR_W,
      columnLeft: 0,
      columnRight: 80 * CHAR_W,
    });
  }
  finishLines(lines);
  return { lines, source: 'txt', pages: 1, pagesWithoutText: [], notes: [] };
}
