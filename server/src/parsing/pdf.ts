import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { FormattingSignals } from '@resumeforge/shared';
import { unprocessable } from '../lib/errors';

/**
 * PDF → reading-order text.
 *
 * Resumes come from LaTeX, Word, Google Docs, Canva and many other tools, so the
 * text items in a PDF arrive in arbitrary order. This module rebuilds the order a
 * person reads in:
 *
 *  1. Columns are found geometrically: a vertical gutter that no text crosses.
 *     A sidebar/two-column page is read column by column; a "timeline" layout
 *     (dates on the left, details on the right) is read row by row.
 *  2. Items are grouped into lines by baseline, with wide gaps kept as a
 *     separator (right-aligned dates, tab stops).
 *  3. Running headers/footers and page numbers repeated across pages are removed.
 *  4. Bullet points that wrap onto several lines are joined back into one line,
 *     using indentation, line spacing and font weight.
 *  5. Letter-spaced headings ("E X P E R I E N C E") and private-use bullet glyphs
 *     (Word's Symbol font) are normalised.
 */

export interface ExtractedFile {
  text: string;
  signals: FormattingSignals;
}

interface Item { str: string; x: number; y: number; w: number; h: number; bold: boolean }
interface Line { y: number; h: number; x0: number; x1: number; text: string; bold: boolean; page: number; pageH: number; block: number; colRight: number; colLeft: number }

const MAX_PAGES = 10;
const ICON_FONT_RE = /(awesome|icon|symbol|wingding|dingbat|material|glyph|zapf)/i;
const DECORATIVE_FONT_RE = /(script|brush|handwrit|comic|chalk|marker|calligraph|stencil)/i;
const BOLD_FONT_RE = /(bold|black|heavy|semibold|demi|cmbx|bx\d|-bd|,b\b)/i;
const PRIVATE_USE_RE = /[-]/g;
/** private-use code points that Word/Symbol/Wingdings use for list bullets */
const PUA_BULLETS = new Set([0xf0b7, 0xf0a7, 0xf076, 0xf0d8, 0xf0fc, 0xf06e, 0xf0a8, 0xf0e0, 0xf075, 0xf06c, 0xf0b2]);
const CONTACT_RE = /(@|\+?\d[\d\s().-]{8,}\d|linkedin|github)/i;
const DATEISH_RE = /^\(?\s*((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*'?\d{2,4}|(19|20)\d{2}|\d{1,2}\/(19|20)?\d{2}|present|current|now)\b/i;
const BULLET_START_RE = /^\s*[•●▪◦‣∙·*➢➤►✓✔■□○◆◇–\-]\s*/;
const PAGE_NUMBER_RE = /^(page\s*)?\d{1,2}(\s*(of|\/)\s*\d{1,2})?$/i;

function normaliseItemText(s: string): string {
  // a lone control or private-use glyph is almost always a list bullet from a font without a Unicode map
  if (/^\s*[\u0001-\u0008\u000e-\u001f\u007f-\u009f\uE000-\uF8FF]\s*$/.test(s)) return '•';
  s = s.replace(/[\u0001-\u0008\u000e-\u001f\u007f-\u009f]/g, (c, i: number) => (i === 0 ? '•' : ''));
  let out = '';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    if (PUA_BULLETS.has(cp)) out += '•';
    else out += ch;
  }
  // common ligatures some PDFs leave unmapped
  return out.replace(/ﬁ/g, 'fi').replace(/ﬂ/g, 'fl').replace(/ﬀ/g, 'ff').replace(/ﬃ/g, 'ffi').replace(/ﬄ/g, 'ffl').replace(/­/g, '');
}

/** "E X P E R I E N C E" → "EXPERIENCE" (only for runs of 4+ single letters). */
export function collapseLetterSpacing(text: string): string {
  return text
    .split(/(\s{2,})/)
    .map((chunk) => (/^(?:[A-Za-z&] ){3,}[A-Za-z&]$/.test(chunk) ? chunk.replace(/ /g, '') : chunk))
    .join('')
    .replace(/^((?:[A-Za-z&] ){3,}[A-Za-z&])(?=\s{2,}|$)/, (m) => m.replace(/ /g, ''));
}

/** Groups items into baseline-aligned lines. */
function buildLines(items: Item[], page: number, pageH: number, block: number): Line[] {
  const sorted = items.filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Item[][] = [];
  const ys: number[] = [];
  for (const it of sorted) {
    const tol = Math.max(1.5, it.h * 0.45);
    let idx = -1;
    for (let k = groups.length - 1; k >= Math.max(0, groups.length - 3); k--) if (Math.abs(ys[k] - it.y) <= tol) { idx = k; break; }
    if (idx >= 0) groups[idx].push(it);
    else { groups.push([it]); ys.push(it.y); }
  }
  const colLeft = Math.min(...items.map((i) => i.x));
  const colRight = Math.max(...items.map((i) => i.x + i.w));
  const lines: Line[] = groups.map((g, k) => {
    g.sort((a, b) => a.x - b.x);
    let text = '';
    let prevEnd = -Infinity;
    const h = Math.max(...g.map((i) => i.h));
    for (const it of g) {
      const gap = it.x - prevEnd;
      if (text && !text.endsWith(' ') && !it.str.startsWith(' ')) {
        if (gap > h * 1.6) text += '   ';
        else if (gap > Math.max(0.8, it.h * 0.12)) text += ' ';
      } else if (text && gap > h * 1.6 && !/\s{3}$/.test(text)) text = text.replace(/\s*$/, '   ');
      text += it.str;
      prevEnd = it.x + it.w;
    }
    const boldChars = g.filter((i) => i.bold).reduce((n, i) => n + i.str.trim().length, 0);
    const allChars = g.reduce((n, i) => n + i.str.trim().length, 0) || 1;
    return {
      y: ys[k], h, x0: g[0].x, x1: Math.max(...g.map((i) => i.x + i.w)),
      text: collapseLetterSpacing(text.replace(/[ \t]+$/, '').replace(/^\s+/, '')),
      bold: boldChars / allChars > 0.6, page, pageH, block, colLeft, colRight,
    };
  });
  return lines.sort((a, b) => b.y - a.y);
}

/** Finds a vertical gutter (x range no text crosses) that splits the page into two columns. */
function findGutter(items: Item[], width: number): { start: number; end: number } | null {
  const body = items.filter((i) => i.str.trim());
  if (body.length < 20) return null;
  const step = 2;
  let best: { start: number; end: number } | null = null;
  let runStart = -1;
  const crossing = (x: number) => body.filter((i) => i.x < x && i.x + i.w > x).length;
  const allowed = Math.max(1, Math.floor(body.length * 0.03)); // a centred name or full-width rule may cross
  for (let x = width * 0.12; x <= width * 0.8; x += step) {
    const free = crossing(x) <= allowed;
    if (free && runStart < 0) runStart = x;
    if ((!free || x + step > width * 0.8) && runStart >= 0) {
      const end = free ? x : x - step;
      if (end - runStart >= 9 && (!best || end - runStart > best.end - best.start)) best = { start: runStart, end };
      runStart = -1;
    }
  }
  if (!best) return null;
  const mid = (best.start + best.end) / 2;
  const left = body.filter((i) => i.x + i.w <= mid);
  const right = body.filter((i) => i.x >= mid);
  // both sides must hold real content, spread over many lines
  const distinctY = (xs: Item[]) => new Set(xs.map((i) => Math.round(i.y / 3))).size;
  if (left.length < body.length * 0.12 || right.length < body.length * 0.12) return null;
  if (distinctY(left) < 6 || distinctY(right) < 6) return null;
  return best;
}

function isDateLike(text: string): boolean {
  return DATEISH_RE.test(text.trim()) && text.trim().split(/\s+/).length <= 6;
}

/**
 * Splits a page into reading-order lines. Lines that cross the gutter (a centred
 * name, a full-width heading) stay where they are; runs of lines between them are
 * read column by column — or row by row for timeline tables.
 */
function pageLines(items: Item[], width: number, height: number, page: number, blockBase: number): { lines: Line[]; multiColumn: boolean } {
  const gutter = findGutter(items, width);
  if (!gutter) return { lines: buildLines(items, page, height, blockBase), multiColumn: false };
  const mid = (gutter.start + gutter.end) / 2;
  const crosses = (i: Item) => i.x < gutter.start + 1 && i.x + i.w > gutter.end - 1;
  // provisional full-page lines, to find which rows cross the gutter
  const rows = buildLines(items, page, height, 0);
  const crossingYs = rows.filter((r) => items.some((i) => Math.abs(i.y - r.y) <= Math.max(1.5, i.h * 0.45) && crosses(i))).map((r) => r.y);

  const leftItems = items.filter((i) => !crosses(i) && i.x + i.w / 2 < mid);
  const rightItems = items.filter((i) => !crosses(i) && i.x + i.w / 2 >= mid);
  const leftLines = buildLines(leftItems, page, height, 0);
  const rightLines = buildLines(rightItems, page, height, 0);
  // timeline layout: the left column is mostly dates aligned with right-hand rows
  const leftDates = leftLines.filter((l) => isDateLike(l.text)).length;
  const timeline = leftLines.length > 0 && leftDates / leftLines.length >= 0.6;
  if (timeline) return { lines: buildLines(items, page, height, blockBase), multiColumn: true };

  const out: Line[] = [];
  const fullLines = buildLines(items.filter(crosses), page, height, blockBase);
  // walk top→bottom: each crossing row ends a band
  const cuts = [...new Set(crossingYs)].sort((a, b) => b - a);
  let upper = Infinity;
  let block = blockBase + 1;
  const flushBand = (lo: number, hi: number) => {
    const inBand = (l: Line) => l.y < hi && l.y > lo;
    for (const l of leftLines.filter(inBand)) out.push({ ...l, block });
    block++;
    for (const l of rightLines.filter(inBand)) out.push({ ...l, block });
    block++;
  };
  for (const cy of cuts) {
    flushBand(cy, upper);
    for (const l of fullLines.filter((f) => Math.abs(f.y - cy) < 0.5)) out.push({ ...l, block });
    block++;
    upper = cy;
  }
  flushBand(-Infinity, upper);
  return { lines: out, multiColumn: true };
}

/** Joins bullet points that wrapped onto several lines back into one line. */
function joinWrappedLines(lines: Line[]): string[] {
  const out: string[] = [];
  let prev: Line | null = null;
  let inBullet = false;
  let bulletTextX = 0;
  const pitch = (a: Line, b: Line) => a.y - b.y;
  for (const l of lines) {
    const startsBullet = BULLET_START_RE.test(l.text) && !/^[-–]\s*\d/.test(l.text);
    let joined = false;
    if (prev && inBullet && !startsBullet && prev.page === l.page && prev.block === l.block) {
      const gap = pitch(prev, l);
      const normalSpacing = gap > 0 && gap <= Math.max(prev.h, l.h) * 1.55;
      const colWidth = l.colRight - l.colLeft || 1;
      const prevFull = prev.x1 >= l.colRight - colWidth * 0.14;
      const hanging = l.x0 >= bulletTextX - 2;
      const looksLikeHeader = l.bold && !prev.bold;
      const endsWithDate = /(\d{4}|present|current)\s*\)?$/i.test(l.text) && /\b(19|20)\d{2}\b/.test(l.text) && l.text.split(/\s+/).length <= 10;
      if (normalSpacing && (hanging || prevFull) && !looksLikeHeader && !endsWithDate && !/^[A-Z][A-Z &]{3,}$/.test(l.text)) {
        const last = out[out.length - 1];
        // undo end-of-line hyphenation ("in-" + "ventory")
        if (/[a-z]-$/.test(last) && /^[a-z]/.test(l.text)) out[out.length - 1] = last.slice(0, -1) + l.text;
        else out[out.length - 1] = `${last} ${l.text}`;
        joined = true;
      }
    }
    // a wrapped paragraph or glyph-less bullet: the previous line runs to the column edge,
    // this one starts at the same left edge, same weight, normal line spacing
    if (!joined && prev && !startsBullet && !inBullet && prev.page === l.page && prev.block === l.block) {
      const gap = pitch(prev, l);
      const colWidth = l.colRight - l.colLeft || 1;
      const prevFull = prev.x1 >= l.colRight - colWidth * 0.12;
      const sameEdge = Math.abs(l.x0 - prev.x0) <= 3;
      const singleField = !/\s{3}/.test(prev.text) && !/\s{3}/.test(l.text);
      const endsSentence = /[.!?:]$/.test(prev.text.trim());
      const endsWithDate = /\b(19|20)\d{2}\s*\)?$/.test(l.text) && l.text.split(/\s+/).length <= 10;
      if (gap > 0 && gap <= Math.max(prev.h, l.h) * 1.55 && prevFull && sameEdge && singleField && !endsSentence && !endsWithDate && prev.bold === l.bold && !prev.bold && !/^[A-Z][A-Z &]{3,}:?$/.test(l.text) && !/^[A-Z][A-Za-z &/+-]{1,28}:\s/.test(l.text)) {
        const last = out[out.length - 1];
        if (/[a-z]-$/.test(last) && /^[a-z]/.test(l.text)) out[out.length - 1] = last.slice(0, -1) + l.text;
        else out[out.length - 1] = `${last} ${l.text}`;
        joined = true;
      }
    }
    if (!joined) {
      out.push(l.text);
      inBullet = startsBullet;
      if (startsBullet) {
        // x where the bullet's text starts (after the glyph)
        const glyphWidth = (l.x1 - l.x0) / Math.max(1, l.text.length);
        bulletTextX = l.x0 + glyphWidth * (l.text.match(BULLET_START_RE)?.[0].length ?? 1);
      }
    }
    prev = l;
  }
  return out;
}

export async function extractPdf(buffer: Buffer): Promise<ExtractedFile> {
  let doc: pdfjs.PDFDocumentProxy;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(buffer),
      // never evaluate font programs from untrusted files
      ...({ isEvalSupported: false } as Record<string, unknown>),
      disableFontFace: true,
      useSystemFonts: false,
      stopAtErrors: false,
      verbosity: 0,
    }).promise;
  } catch (err) {
    const msg = String((err as Error)?.message ?? err);
    if (/password/i.test(msg)) throw unprocessable('This PDF is password-protected. Please upload an unlocked copy.');
    throw unprocessable('This PDF could not be read. It may be corrupted — try exporting it again.');
  }

  const pages = Math.min(doc.numPages, MAX_PAGES);
  const allLines: Line[] = [];
  let images = 0;
  const fonts = new Set<string>();
  let multiColumnPages = 0;
  let rawText = '';
  const IMAGE_OPS = new Set([pdfjs.OPS.paintImageXObject, pdfjs.OPS.paintInlineImageXObject, pdfjs.OPS.paintImageXObjectRepeat, pdfjs.OPS.paintInlineImageXObjectGroup]);

  for (let p = 1; p <= pages; p++) {
    const page = await doc.getPage(p);
    const { width, height } = page.getViewport({ scale: 1 });
    const tc = await page.getTextContent();
    const ops = await page.getOperatorList();
    for (const fn of ops.fnArray) if (IMAGE_OPS.has(fn)) images++;

    const fontNames = new Map<string, string>();
    const items: Item[] = [];
    for (const raw of tc.items) {
      if (!('str' in raw) || !raw.str) continue;
      const t = raw.transform as number[];
      // skip rotated text (watermarks, vertical labels)
      if (Math.abs(t[1]) > 0.01 || Math.abs(t[2]) > 0.01) continue;
      let real = fontNames.get(raw.fontName);
      if (real === undefined) {
        real = '';
        try {
          const f = page.commonObjs.get(raw.fontName) as { name?: string } | undefined;
          real = f?.name?.replace(/^[A-Z]{6}\+/, '') ?? '';
        } catch { /* font not resolved */ }
        fontNames.set(raw.fontName, real);
        if (real) fonts.add(real);
      }
      const family = (tc.styles as Record<string, { fontFamily?: string }>)[raw.fontName]?.fontFamily ?? '';
      rawText += raw.str;
      items.push({ str: normaliseItemText(raw.str), x: t[4], y: t[5], w: raw.width, h: Math.abs(t[3]) || raw.height || 10, bold: BOLD_FONT_RE.test(real) || BOLD_FONT_RE.test(family) });
    }
    if (!items.length) { page.cleanup(); continue; }
    const { lines, multiColumn } = pageLines(items, width, height, p, p * 1000);
    if (multiColumn) multiColumnPages++;
    allLines.push(...lines);
    page.cleanup();
  }
  await doc.destroy();

  // ---- running headers/footers and page numbers --------------------------------------
  const inBand = (l: Line) => l.y > l.pageH * 0.92 || l.y < l.pageH * 0.07;
  const keyOf = (l: Line) => l.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const seen = new Map<string, Set<number>>();
  for (const l of allLines.filter(inBand)) seen.set(keyOf(l), (seen.get(keyOf(l)) ?? new Set()).add(l.page));
  let headerFooterText = false;
  let contactInHeader = false;
  const repeated = new Set<string>();
  for (const [k, ps] of seen) {
    if (ps.size >= 2) {
      repeated.add(k);
      headerFooterText = true;
      if (CONTACT_RE.test(k)) contactInHeader = true;
    }
  }
  const kept = allLines.filter((l) => {
    if (!inBand(l)) return true;
    if (PAGE_NUMBER_RE.test(l.text.trim())) return false;
    // repeated header/footer text is dropped, except contact details (kept so nothing is lost)
    if (repeated.has(keyOf(l)) && !CONTACT_RE.test(l.text)) return false;
    return true;
  });
  // keep only the first copy of contact text that repeats on every page
  const seenContact = new Set<string>();
  const deduped = kept.filter((l) => {
    if (!inBand(l) || !repeated.has(keyOf(l))) return true;
    if (seenContact.has(keyOf(l))) return false;
    seenContact.add(keyOf(l));
    return true;
  });

  const text = joinWrappedLines(deduped).join('\n');
  const iconGlyphs = (rawText.match(PRIVATE_USE_RE) ?? []).filter((c) => !PUA_BULLETS.has(c.codePointAt(0)!)).length;
  const fontList = [...fonts];
  // Symbol/OpenSymbol only carry list bullets in Word/LibreOffice files — not an icon font
  const unusualFonts = fontList.filter((f) => (ICON_FONT_RE.test(f) && !/^(open)?symbol/i.test(f)) || DECORATIVE_FONT_RE.test(f));
  const nonWs = text.replace(/\s/g, '').length;

  return {
    text: text.replace(PRIVATE_USE_RE, ' '),
    signals: {
      source: 'pdf',
      pages: doc.numPages,
      textLength: nonWs,
      multiColumn: multiColumnPages > 0,
      images,
      iconGlyphs: iconGlyphs + (fontList.some((f) => ICON_FONT_RE.test(f) && !/opensymbol|^symbol/i.test(f)) && iconGlyphs === 0 ? 1 : 0),
      headerFooterText,
      contactInHeader,
      fonts: fontList.slice(0, 12),
      unusualFonts,
      likelyScanned: nonWs < 150,
    },
  };
}
