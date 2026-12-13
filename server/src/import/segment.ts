/**
 * Stage 3: logical lines and entry segmentation inside a section.
 *
 * Wrapped lines are joined back first (a bullet's continuation lines, a paragraph that
 * runs to the column edge). Then a section is cut into entries. A line starts a NEW entry
 * when any of these holds:
 *   a) its right-column text is a date or date range (and the current entry already has
 *      dates, bullets or a second line);
 *   b) it is bold, not a bullet, and the previous line was a bullet or the section start;
 *   c) it has no glyph, is less indented than the bullets, and carries a "|" / " — "
 *      separator or right-column text, with the same style as the current entry's header;
 *   d) it repeats the current header's style and position after indented detail lines.
 */
import { extractDateRange, parseDateRange } from './fields';
import { joinWrapped, splitTopLevel } from './text';
import type { Line, LogicalLine, SectionKind } from './types';

/** A "|", " — " or " – " separator outside parentheses. */
const hasSep = (t: string) => splitTopLevel(t, ['|', ' — ', ' – ']).length > 1;
const LABEL_START_RE = /^[^:,()|]{1,40}:\s/;

function fromLine(l: Line): LogicalLine {
  return {
    text: l.text,
    leftText: l.leftText,
    rightText: l.rightText,
    rightParts: [...l.rightParts],
    runs: l.runs.map((r) => ({ ...r })),
    bullet: l.startsWithBulletGlyph,
    bold: l.bold,
    leadBold: l.leadBold,
    italic: l.italic,
    x: l.x,
    glyphX: l.glyphX,
    indent: l.indent,
    fontSize: l.fontSize,
    source: [l],
  };
}

function canContinue(cur: LogicalLine, prev: Line, l: Line, kind: SectionKind): boolean {
  if (l.startsWithBulletGlyph || l.rightText || l.hardBreak || !l.leftText) return false;
  if (l.block !== prev.block || l.page !== prev.page) return false;
  if (!(l.gapAbove <= Math.max(prev.fontSize, l.fontSize) * 1.75)) return false;
  if (cur.bullet) {
    // hanging indent: the wrapped line starts where the bullet's text starts
    if (l.x >= cur.x - 1.5) return !(l.leadBold && !prev.bold && hasSep(l.leftText));
    // no hanging indent: the wrapped line starts under the glyph and reads as a continuation
    return l.x >= (cur.glyphX ?? cur.x) - 1.5 && !l.leadBold && (/^[\p{Ll}\d(]/u.test(l.leftText) || !/[.!?:]$/.test(prev.leftText.trim()));
  }
  if (cur.rightText) return false;
  const sameX = Math.abs(l.x - prev.x) <= 3;
  const sameStyle = l.bold === prev.bold && l.italic === prev.italic && Math.abs(l.fontSize - prev.fontSize) < 0.3;
  if (!sameX || !sameStyle) return false;
  if (hasSep(l.leftText) || (kind === 'skills' && LABEL_START_RE.test(l.leftText))) return false;
  const width = Math.max(1, prev.columnRight - prev.columnLeft);
  const prevFull = prev.x1 >= prev.columnRight - width * 0.15;
  const lower = /^[\p{Ll}]/u.test(l.leftText) || /^(and|of|&|for|in|the|with|to)\b/i.test(l.leftText);
  const openList = /[,&]$/.test(prev.leftText.trim()) || /\b(and|of|for|in|the|with|to|at|on|&)$/i.test(prev.leftText.trim());
  if (parseDateRange(l.leftText)) return false;
  // a finished sentence followed by a capitalised line is a new item, not a wrap
  if (/[.!?]$/.test(prev.leftText.trim()) && /^\p{Lu}/u.test(l.leftText) && !lower) return false;
  return prevFull || lower || openList;
}

/** Joins wrapped lines back into logical lines (hyphens kept: "go-" + "arounds" -> "go-arounds"). */
export function toLogical(lines: Line[], kind: SectionKind): LogicalLine[] {
  const out: LogicalLine[] = [];
  let prev: Line | null = null;
  for (const l of lines) {
    const cur = out[out.length - 1];
    if (cur && prev && canContinue(cur, prev, l, kind)) {
      cur.leftText = joinWrapped(cur.leftText, l.leftText);
      cur.text = cur.leftText;
      const joinsWord = cur.leftText.endsWith(l.leftText) && !cur.leftText.endsWith(` ${l.leftText}`);
      if (!joinsWord) cur.runs.push({ text: ' ', bold: false, italic: false });
      cur.runs.push(...l.runs.map((r) => ({ ...r })));
      cur.source.push(l);
    } else out.push(fromLine(l));
    prev = l;
  }
  return out;
}

export interface Entry {
  header: LogicalLine | null;
  /** non-bullet lines under the header, before the first bullet */
  lines: LogicalLine[];
  bullets: LogicalLine[];
  /** non-bullet lines after the bullets that did not start a new entry */
  after: LogicalLine[];
}

const hasDate = (l: LogicalLine) => l.rightParts.some((p) => parseDateRange(p)) || Boolean(parseDateRange(l.leftText)) || Boolean(extractDateRange(l.leftText));
const entryHasDate = (e: Entry) => [e.header, ...e.lines].some((l) => l && hasDate(l));
const sameStyle = (a: LogicalLine, b: LogicalLine) => a.leadBold === b.leadBold && a.italic === b.italic && Math.abs(a.fontSize - b.fontSize) < 0.6;

export function segmentEntries(ls: LogicalLine[]): Entry[] {
  const entries: Entry[] = [];
  const bulletLines = ls.filter((l) => l.bullet);
  const bulletX = bulletLines.length ? Math.min(...bulletLines.map((l) => l.glyphX ?? l.x)) : Infinity;
  let cur: Entry | null = null;
  ls.forEach((l, i) => {
    const prev = ls[i - 1];
    if (l.bullet) {
      if (!cur) {
        cur = { header: null, lines: [], bullets: [], after: [] };
        entries.push(cur);
      }
      if (cur.after.length) cur.bullets.push(...cur.after.splice(0));
      cur.bullets.push(l);
      return;
    }
    let isNew = !cur;
    if (cur) {
      const e: Entry = cur;
      const rightDate = l.rightParts.some((p) => parseDateRange(p)) || (Boolean(parseDateRange(l.leftText)) && l.rightParts.length > 0);
      const lessIndented = l.x < bulletX - 1.5 || !Number.isFinite(bulletX);
      const header = e.header;
      if (rightDate && (entryHasDate(e) || e.bullets.length > 0 || e.after.length > 0 || e.lines.length >= 1)) isNew = true;
      else if (l.leadBold && (prev?.bullet || e.bullets.length > 0) && !l.italic) isNew = true;
      else if (lessIndented && !parseDateRange(l.leftText) && (hasSep(l.leftText) || l.rightParts.length > 0) && (e.bullets.length > 0 || (header && sameStyle(l, header) && !header.italic))) isNew = true;
      else if (header && Math.abs(l.x - header.x) <= 3 && sameStyle(l, header) && [...e.lines, ...e.after].some((x) => x.x > header.x + 4)) isNew = true;
      // a header styled like the current one, once the current entry is complete
      else if (header && l.leadBold && !l.italic && header.leadBold && entryHasDate(e) && e.lines.length >= 1 && Math.abs(l.x - header.x) <= 3) isNew = true;
    }
    if (isNew) {
      cur = { header: l, lines: [], bullets: [], after: [] };
      entries.push(cur);
      return;
    }
    const e = cur!;
    // indented detail lines under a header without glyphs are the entry's points
    // (a row with only right-column text, such as a location, is a detail of the header)
    if (e.bullets.length || (e.header && l.leftText && l.x > e.header.x + 4)) e.after.push(l);
    else e.lines.push(l);
  });
  return entries;
}
