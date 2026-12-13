import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { unprocessable } from '../../lib/errors';
import { normalizeItemText, stripBulletGlyph } from '../text';
import type { ExtractedDoc, Line, Run } from '../types';

/**
 * PDF -> Line[] using the text layer's geometry (pdfjs getTextContent).
 *
 *  - Items are grouped into lines by baseline (tolerance 0.4 x font height) and sorted by x.
 *  - A gap wider than 2 x the average character width is a column break. Text after such
 *    a gap that starts past 60 % of the column width is right-column text (dates,
 *    locations, links) and is kept apart from the left text.
 *  - Bold / italic come from the font name ("Calibri,Bold", "Arial-BoldMT", "CMBX10").
 *  - Sidebar layouts are split at a vertical gutter and read column by column.
 *  - Running headers, footers and page numbers repeated on several pages are dropped.
 */

interface Item {
  str: string;
  x: number;
  /** baseline, PDF coordinates (bottom-up) */
  y: number;
  w: number;
  h: number;
  bold: boolean;
  italic: boolean;
}

const MAX_PAGES = 10;
const BOLD_FONT_RE = /(bold|black|heavy|semibold|demi|cmbx|cmb\d|bx\d|-bd\b|,b\b|\bbd\b|-b$)/i;
const ITALIC_FONT_RE = /(italic|oblique|cmti|cmsl|,i\b|-it\b|-i$|\bit$)/i;
const PAGE_NUMBER_RE = /^(page\s*)?\d{1,2}(\s*(of|\/)\s*\d{1,2})?$/i;
const CONTACT_RE = /(@|\+?\d[\d\s().-]{8,}\d|linkedin|github)/i;
const DATEISH_RE = /^\(?\s*((jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*'?\d{2,4}|(19|20)\d{2}|\d{1,2}\/(19|20)?\d{2}|present|current|now)\b/i;

const isBlank = (s: string) => !s.trim();

/** Finds a vertical gutter (an x range no text crosses) that splits the page into two columns. */
function findGutter(items: Item[], width: number): { start: number; end: number } | null {
  const body = items.filter((i) => !isBlank(i.str));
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
  const distinctY = (xs: Item[]) => new Set(xs.map((i) => Math.round(i.y / 3))).size;
  if (left.length < body.length * 0.12 || right.length < body.length * 0.12) return null;
  if (distinctY(left) < 6 || distinctY(right) < 6) return null;
  return best;
}

interface Region {
  left: number;
  right: number;
}

/** Groups items into baseline-aligned lines and splits each into left and right text. */
function buildLines(items: Item[], region: Region, page: number, pageH: number, block: number): Line[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const groups: Array<{ y: number; h: number; items: Item[] }> = [];
  for (const it of sorted) {
    const g = groups.find((x) => Math.abs(x.y - it.y) <= Math.max(1, 0.4 * Math.max(x.h, it.h)));
    if (g) {
      g.items.push(it);
      if (!isBlank(it.str)) g.h = Math.max(g.h, it.h);
    } else groups.push({ y: it.y, h: isBlank(it.str) ? 0 : it.h, items: [it] });
  }
  const width = Math.max(1, region.right - region.left);
  const lines: Line[] = [];
  for (const g of groups) {
    const all = g.items.sort((a, b) => a.x - b.x);
    const solid = all.filter((i) => !isBlank(i.str));
    if (!solid.length) continue;
    const chars = solid.reduce((n, i) => n + i.str.length, 0);
    const avgChar = solid.reduce((n, i) => n + i.w, 0) / Math.max(1, chars);
    const fontSize = Math.max(...solid.map((i) => i.h));

    // walk items left to right, splitting into cells at large gaps
    const cells: Array<{ x: number; x1: number; runs: Run[]; text: string }> = [];
    let cur: (typeof cells)[number] | null = null;
    let prevEnd = -Infinity;
    let pendingSpace = false;
    for (const it of all) {
      if (isBlank(it.str)) {
        pendingSpace = true;
        continue;
      }
      const gap = it.x - prevEnd;
      if (!cur || gap > Math.max(2 * avgChar, fontSize * 0.9)) {
        cur = { x: it.x, x1: it.x + it.w, runs: [], text: '' };
        cells.push(cur);
      } else if ((pendingSpace || gap > fontSize * 0.15) && !/\s$/.test(cur.text) && !/^\s/.test(it.str)) {
        cur.text += ' ';
        const last = cur.runs[cur.runs.length - 1];
        if (last) last.text += ' ';
      }
      cur.text += it.str;
      const last = cur.runs[cur.runs.length - 1];
      if (last && last.bold === it.bold && last.italic === it.italic) last.text += it.str;
      else cur.runs.push({ text: it.str, bold: it.bold, italic: it.italic });
      cur.x1 = Math.max(cur.x1, it.x + it.w);
      prevEnd = it.x + it.w;
      pendingSpace = false;
    }
    // cells starting past 60 % of the column are the right column; the rest is left text
    const firstRight = cells.findIndex((c, k) => k > 0 && c.x >= region.left + width * 0.6);
    // a single short cell pushed against the right edge (a location or date on its own row)
    // belongs to the right column too
    const rightOnly = cells.length === 1 && cells[0].x >= region.left + width * 0.6 && region.right - cells[0].x1 <= avgChar * 2 && !stripBulletGlyph(cells[0].text.trim());
    if (rightOnly) {
      const c = cells[0];
      const rightPart = c.text.replace(/\s+/g, ' ').trim();
      if (!rightPart) continue;
      lines.push({
        text: rightPart,
        leftText: '',
        rightText: rightPart,
        rightParts: [rightPart],
        runs: [],
        x: c.x,
        glyphX: null,
        y: pageH - g.y,
        fontSize,
        bold: c.runs.every((r) => !r.text.trim() || r.bold),
        leadBold: Boolean(c.runs.find((r) => r.text.trim())?.bold),
        italic: c.runs.every((r) => !r.text.trim() || r.italic),
        page,
        startsWithBulletGlyph: false,
        indent: 0,
        block,
        gapAbove: Infinity,
        hardBreak: false,
        headingStyle: false,
        x1: c.x,
        columnLeft: region.left,
        columnRight: region.right,
      });
      continue;
    }
    const leftCells = firstRight > 0 ? cells.slice(0, firstRight) : cells;
    const rightCells = firstRight > 0 ? cells.slice(firstRight) : [];
    let runs: Run[] = [];
    leftCells.forEach((c, k) => {
      if (k > 0) runs.push({ text: ' ', bold: false, italic: false });
      runs.push(...c.runs);
    });
    let leftText = leftCells.map((c) => c.text.trim()).join(' ').replace(/\s+/g, ' ').trim();
    let x = leftCells[0].x;
    let glyphX: number | null = null;
    let bullet = false;
    const stripped = stripBulletGlyph(leftText);
    if (stripped) {
      bullet = true;
      glyphX = x;
      leftText = stripped.rest;
      // drop the glyph from the runs and find where the text after it starts
      let toDrop = stripped.glyph.length;
      runs = runs
        .map((r) => {
          if (toDrop <= 0) return r;
          const t = r.text.replace(/^\s+/, '');
          const cut = Math.min(toDrop, t.length);
          toDrop -= cut;
          return { ...r, text: t.slice(cut) };
        })
        .filter((r) => r.text.length > 0);
      if (runs[0]) runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, '') };
      // the glyph is usually its own item; otherwise estimate where the text after it starts
      const glyphOnly = solid[0].str.trim() === stripped.glyph;
      x = glyphOnly && solid[1] ? solid[1].x : x + avgChar * 2;
    }
    runs = mergeRuns(runs);
    const boldChars = runs.filter((r) => r.bold).reduce((n, r) => n + r.text.trim().length, 0);
    const italicChars = runs.filter((r) => r.italic).reduce((n, r) => n + r.text.trim().length, 0);
    const allChars = runs.reduce((n, r) => n + r.text.trim().length, 0) || 1;
    const lead = runs.find((r) => r.text.trim());
    const rightParts = rightCells.map((c) => c.text.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const rightText = rightParts.join(' ');
    if (!leftText && !rightText) continue;
    lines.push({
      text: [leftText, rightText].filter(Boolean).join('   '),
      leftText,
      rightText,
      rightParts,
      runs,
      x,
      glyphX,
      y: pageH - g.y,
      fontSize,
      bold: boldChars / allChars > 0.6,
      leadBold: Boolean(lead?.bold),
      italic: italicChars / allChars > 0.6,
      page,
      startsWithBulletGlyph: bullet,
      indent: 0,
      block,
      gapAbove: Infinity,
      hardBreak: false,
      headingStyle: false,
      x1: leftCells[leftCells.length - 1].x1,
      columnLeft: region.left,
      columnRight: region.right,
    });
  }
  return lines.sort((a, b) => a.y - b.y);
}

function mergeRuns(runs: Run[]): Run[] {
  const out: Run[] = [];
  for (const r of runs) {
    const last = out[out.length - 1];
    // a space between two runs of the same style belongs to them
    if (last && last.bold === r.bold && last.italic === r.italic) last.text += r.text;
    else if (last && !r.text.trim()) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

function isDateLike(text: string): boolean {
  return DATEISH_RE.test(text.trim()) && text.trim().split(/\s+/).length <= 6;
}

/** Splits a page into reading-order lines, column by column for sidebar layouts. */
function pageLines(items: Item[], width: number, height: number, page: number, blockBase: number): { lines: Line[]; multiColumn: boolean } {
  const solid = items.filter((i) => !isBlank(i.str));
  const contentLeft = Math.min(...solid.map((i) => i.x));
  const contentRight = Math.max(...solid.map((i) => i.x + i.w));
  // right-column cut-off is measured on the page, as a reader sees it
  const full: Region = { left: Math.min(contentLeft, width * 0.1), right: Math.max(contentRight, width * 0.9) };
  const gutter = findGutter(items, width);
  if (!gutter) return { lines: buildLines(items, full, page, height, blockBase), multiColumn: false };

  const mid = (gutter.start + gutter.end) / 2;
  const crosses = (i: Item) => i.x < gutter.start + 1 && i.x + i.w > gutter.end - 1;
  const leftItems = items.filter((i) => !crosses(i) && i.x + i.w / 2 < mid);
  const rightItems = items.filter((i) => !crosses(i) && i.x + i.w / 2 >= mid);
  const leftRegion: Region = { left: full.left, right: gutter.start };
  const rightRegion: Region = { left: gutter.end, right: full.right };
  const leftLines = buildLines(leftItems, leftRegion, page, height, 0);
  // timeline layout: the left column is mostly dates aligned with right-hand rows
  const leftDates = leftLines.filter((l) => isDateLike(l.text)).length;
  if (leftLines.length > 0 && leftDates / leftLines.length >= 0.6) return { lines: buildLines(items, full, page, height, blockBase), multiColumn: true };
  const rightLines = buildLines(rightItems, rightRegion, page, height, 0);

  // rows that cross the gutter (a centred name, a full-width heading) cut the page into bands
  const crossingLines = buildLines(items.filter(crosses), full, page, height, 0);
  const out: Line[] = [];
  let upper = -Infinity;
  let block = blockBase + 1;
  const flushBand = (lo: number, hi: number) => {
    const inBand = (l: Line) => l.y > lo && l.y < hi;
    for (const l of leftLines.filter(inBand)) out.push({ ...l, block });
    block++;
    for (const l of rightLines.filter(inBand)) out.push({ ...l, block });
    block++;
  };
  for (const c of crossingLines) {
    flushBand(upper, c.y);
    out.push({ ...c, block });
    block++;
    upper = c.y;
  }
  flushBand(upper, Infinity);
  return { lines: out, multiColumn: true };
}

export interface PdfExtraction extends ExtractedDoc {
  multiColumnPages: number;
  images: number;
  fonts: string[];
  rawText: string;
  headerFooterText: boolean;
  contactInHeader: boolean;
}

export async function extractPdfLines(buffer: Buffer): Promise<PdfExtraction> {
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
  const lines: Line[] = [];
  const pagesWithoutText: number[] = [];
  const fonts = new Set<string>();
  let multiColumnPages = 0;
  let images = 0;
  let rawText = '';
  let pageOffset = 0;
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
        } catch {
          /* font not resolved */
        }
        fontNames.set(raw.fontName, real);
        if (real) fonts.add(real);
      }
      const family = (tc.styles as Record<string, { fontFamily?: string }>)[raw.fontName]?.fontFamily ?? '';
      rawText += raw.str + (raw.hasEOL ? '\n' : '');
      items.push({
        str: normalizeItemText(raw.str),
        x: t[4],
        y: t[5],
        w: raw.width,
        h: Math.abs(t[3]) || raw.height || 10,
        bold: BOLD_FONT_RE.test(real) || BOLD_FONT_RE.test(family),
        italic: ITALIC_FONT_RE.test(real) || ITALIC_FONT_RE.test(family),
      });
    }
    if (!items.some((i) => !isBlank(i.str))) {
      pagesWithoutText.push(p);
      page.cleanup();
      pageOffset += height;
      continue;
    }
    const res = pageLines(items, width, height, p, p * 1000);
    if (res.multiColumn) multiColumnPages++;
    for (const l of res.lines) lines.push({ ...l, y: l.y + pageOffset });
    pageOffset += height;
    page.cleanup();
  }
  await doc.destroy();

  // ---- running headers / footers and page numbers ----------------------------------------
  const pageOf = (l: Line) => l.page;
  const pageHeights = new Map<number, { top: number; h: number }>();
  {
    let off = 0;
    for (let p = 1; p <= pages; p++) {
      const ls = lines.filter((l) => pageOf(l) === p);
      const h = ls.length ? Math.max(...ls.map((l) => l.y)) - Math.min(...ls.map((l) => l.y)) : 0;
      pageHeights.set(p, { top: ls.length ? Math.min(...ls.map((l) => l.y)) : off, h });
      off += h;
    }
  }
  const inBand = (l: Line) => {
    const ph = pageHeights.get(l.page)!;
    const rel = (l.y - ph.top) / Math.max(1, ph.h);
    return pages > 1 && (rel < 0.04 || rel > 0.96);
  };
  const keyOf = (l: Line) => l.text.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  const seen = new Map<string, Set<number>>();
  for (const l of lines.filter(inBand)) seen.set(keyOf(l), (seen.get(keyOf(l)) ?? new Set()).add(l.page));
  const repeated = new Set([...seen].filter(([, ps]) => ps.size >= 2).map(([k]) => k));
  const headerFooterText = repeated.size > 0;
  const contactInHeader = [...repeated].some((k) => CONTACT_RE.test(k));
  const seenContact = new Set<string>();
  const kept = lines.filter((l) => {
    if (pages > 1 && PAGE_NUMBER_RE.test(l.text.trim()) && (l.y - pageHeights.get(l.page)!.top) / Math.max(1, pageHeights.get(l.page)!.h) > 0.9) return false;
    if (!inBand(l) || !repeated.has(keyOf(l))) return true;
    // repeated contact details are kept once so nothing is lost
    if (CONTACT_RE.test(l.text) && !seenContact.has(keyOf(l))) {
      seenContact.add(keyOf(l));
      return true;
    }
    return false;
  });

  finishLines(kept);
  return {
    lines: kept,
    source: 'pdf',
    pages: doc.numPages,
    pagesWithoutText,
    notes: pagesWithoutText.length ? [`Page(s) ${pagesWithoutText.join(', ')} have no text layer (scanned image).`] : [],
    multiColumnPages,
    images,
    fonts: [...fonts],
    rawText,
    headerFooterText,
    contactInHeader,
  };
}

/** Fills indent (x relative to the column's left text edge) and the gap to the line above. */
export function finishLines(lines: Line[]): void {
  const byBlock = new Map<number, Line[]>();
  for (const l of lines) byBlock.set(l.block, [...(byBlock.get(l.block) ?? []), l]);
  for (const ls of byBlock.values()) {
    const left = Math.min(...ls.map((l) => l.glyphX ?? l.x));
    for (const l of ls) l.indent = Math.round(((l.glyphX ?? l.x) - left) * 10) / 10;
  }
  for (let i = 0; i < lines.length; i++) {
    const prev = lines[i - 1];
    const l = lines[i];
    l.gapAbove = prev && prev.block === l.block && prev.page === l.page ? l.y - prev.y : Infinity;
  }
}
