import JSZip from 'jszip';
import { unprocessable } from '../../lib/errors';
import { normalizeItemText, stripBulletGlyph } from '../text';
import type { ExtractedDoc, Line, Run } from '../types';
import { finishLines } from './pdf';

/**
 * DOCX -> Line[] straight from word/document.xml (no HTML conversion), so run styles,
 * tabs and list numbering survive:
 *
 *  - every paragraph is one line (a manual line break starts a new line);
 *  - a tab (or right tab stop) is a column break: text after it is right-column text;
 *  - list paragraphs (w:numPr) and "• text" paragraphs are bullets;
 *  - bold / italic / size come from the run, then its character style, then the
 *    paragraph style chain, then the document defaults;
 *  - table rows become lines: the first cell is left text, later cells right text.
 *    A cell that holds many paragraphs (a layout column) is read top to bottom.
 */

interface Style {
  bold?: boolean;
  italic?: boolean;
  size?: number;
  basedOn?: string;
  heading?: boolean;
  /** a list style ("List Bullet") or a style with numbering */
  list?: boolean;
}

interface RunState {
  text: string;
  bold?: boolean;
  italic?: boolean;
  size?: number;
  style?: string;
}

interface Para {
  runs: RunState[];
  style?: string;
  list: boolean;
  indentPt: number;
  borderBelow: boolean;
  /** table position: row id and cell index */
  row?: number;
  cell?: number;
}

const decode = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&');

const attr = (attrs: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(attrs)?.[1];
/** <w:b/>, <w:b w:val="true"/> = on; w:val="0"/"false" = off */
const onOff = (attrs: string) => !/w:val="(0|false|off)"/.test(attrs);

function parseStyles(xml: string): { styles: Map<string, Style>; defaultSize: number } {
  const styles = new Map<string, Style>();
  let defaultSize = 11;
  const dd = /<w:rPrDefault>([\s\S]*?)<\/w:rPrDefault>/.exec(xml)?.[1] ?? '';
  const ds = /<w:sz w:val="(\d+)"/.exec(dd)?.[1];
  if (ds) defaultSize = Number(ds) / 2;
  for (const m of xml.matchAll(/<w:style\b([^>]*)>([\s\S]*?)<\/w:style>/g)) {
    const id = attr(m[1], 'w:styleId');
    if (!id) continue;
    const body = m[2];
    const rPr = /<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(body)?.[1] ?? '';
    const name = /<w:name w:val="([^"]*)"/.exec(body)?.[1] ?? '';
    const b = /<w:b(\s[^>]*)?\/>/.exec(rPr);
    const i = /<w:i(\s[^>]*)?\/>/.exec(rPr);
    const sz = /<w:sz w:val="(\d+)"/.exec(rPr)?.[1];
    styles.set(id, {
      bold: b ? onOff(b[1] ?? '') : undefined,
      italic: i ? onOff(i[1] ?? '') : undefined,
      size: sz ? Number(sz) / 2 : undefined,
      basedOn: /<w:basedOn w:val="([^"]*)"/.exec(body)?.[1],
      heading: /^(heading\s*\d|title)$/i.test(name) || /^(Heading\d|Title)$/i.test(id),
      list: /<w:numPr>/.test(/<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(body)?.[1] ?? '') || /^list (bullet|number)/i.test(name) || undefined,
    });
  }
  return { styles, defaultSize };
}

function resolve(styles: Map<string, Style>, id: string | undefined, key: 'bold' | 'italic' | 'size' | 'heading' | 'list'): boolean | number | undefined {
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const s = styles.get(id);
    if (!s) return undefined;
    if (s[key] !== undefined) return s[key];
    id = s.basedOn;
  }
  return undefined;
}

/** Walks the XML once and collects paragraphs (including those inside tables and text boxes). */
function parseParagraphs(xml: string): Para[] {
  const out: Para[] = [];
  const stack: Para[] = [];
  const names: string[] = [];
  let run: RunState | null = null;
  let inText = false;
  let skipDepth = 0;
  let rowId = 0;
  const cellStack: Array<{ row: number; cell: number }> = [];
  const rowCells: number[] = [];
  const TAG = /<(\/?)([A-Za-z0-9:]+)([^>]*?)(\/?)>|([^<]+)/g;
  for (const m of xml.matchAll(TAG)) {
    const [, close, name, attrs, selfClose, text] = m;
    if (text !== undefined) {
      if (inText && run && !skipDepth) run.text += decode(text);
      continue;
    }
    // ignore deleted text, field codes and the fallback copy of drawing content
    const skipTag = name === 'w:del' || name === 'w:instrText' || name === 'mc:Fallback' || name === 'w:delText';
    if (skipTag) {
      if (selfClose) continue;
      skipDepth += close ? -1 : 1;
      continue;
    }
    if (skipDepth) continue;
    const para = stack[stack.length - 1];
    if (!close) {
      if (!selfClose) names.push(name);
      switch (name) {
        case 'w:tr':
          if (!selfClose) {
            rowId++;
            rowCells.push(0);
          }
          break;
        case 'w:tc':
          if (!selfClose) {
            const k = rowCells.length - 1;
            cellStack.push({ row: rowId, cell: rowCells[k] ?? 0 });
            if (k >= 0) rowCells[k]++;
          }
          break;
        case 'w:p': {
          const cell = cellStack[cellStack.length - 1];
          const p: Para = { runs: [], list: false, indentPt: 0, borderBelow: false, row: cell?.row, cell: cell?.cell };
          if (selfClose) out.push(p);
          else stack.push(p);
          break;
        }
        case 'w:pStyle':
          if (para && names.includes('w:pPr')) para.style = attr(attrs, 'w:val');
          break;
        case 'w:numPr':
          if (para) para.list = true;
          break;
        case 'w:ind':
          if (para && names.includes('w:pPr')) {
            const left = attr(attrs, 'w:left') ?? attr(attrs, 'w:start');
            if (left) para.indentPt = Number(left) / 20;
          }
          break;
        case 'w:bottom':
          if (para && names.includes('w:pBdr')) para.borderBelow = true;
          break;
        case 'w:r':
          if (para && !selfClose) run = { text: '' };
          break;
        case 'w:rStyle':
          if (run) run.style = attr(attrs, 'w:val');
          break;
        case 'w:b':
          if (run && names.includes('w:rPr')) run.bold = onOff(attrs);
          break;
        case 'w:i':
          if (run && names.includes('w:rPr')) run.italic = onOff(attrs);
          break;
        case 'w:sz':
          if (run && names.includes('w:rPr')) run.size = Number(attr(attrs, 'w:val') ?? 0) / 2 || undefined;
          break;
        case 'w:t':
          if (!selfClose) inText = true;
          break;
        case 'w:tab':
          if (run && !names.includes('w:tabs') && !names.includes('w:pPr')) run.text += '\t';
          break;
        case 'w:br':
        case 'w:cr':
          if (run && attr(attrs, 'w:type') !== 'page') run.text += '\n';
          break;
        case 'w:noBreakHyphen':
          if (run) run.text += '-';
          break;
        case 'w:sym':
          if (run) run.text += String.fromCodePoint(parseInt(attr(attrs, 'w:char') ?? '2022', 16));
          break;
      }
    } else {
      names.pop();
      switch (name) {
        case 'w:t':
          inText = false;
          break;
        case 'w:r':
          if (run && para) para.runs.push(run);
          run = null;
          break;
        case 'w:p': {
          const p = stack.pop();
          if (p) out.push(p);
          break;
        }
        case 'w:tc':
          cellStack.pop();
          break;
        case 'w:tr':
          rowCells.pop();
          break;
      }
    }
  }
  return out;
}

interface Cell {
  text: string;
  runs: Run[];
}

/** Paragraph -> one or more lines (split at manual line breaks), each split at tabs into cells. */
function paragraphLines(p: Para, styles: Map<string, Style>, defaultSize: number): Array<{ cells: Cell[]; size: number; bold: boolean; italic: boolean; leadingTab: boolean }> {
  const pBold = resolve(styles, p.style, 'bold') as boolean | undefined;
  const pItalic = resolve(styles, p.style, 'italic') as boolean | undefined;
  const pSize = (resolve(styles, p.style, 'size') as number | undefined) ?? defaultSize;
  const styled = p.runs.map((r) => ({
    text: normalizeItemText(r.text),
    bold: r.bold ?? (resolve(styles, r.style, 'bold') as boolean | undefined) ?? pBold ?? false,
    italic: r.italic ?? (resolve(styles, r.style, 'italic') as boolean | undefined) ?? pItalic ?? false,
    size: r.size ?? (resolve(styles, r.style, 'size') as number | undefined) ?? pSize,
  }));
  const out: Array<{ cells: Cell[]; size: number; bold: boolean; italic: boolean; leadingTab: boolean }> = [];
  let cells: Cell[] = [{ text: '', runs: [] }];
  let sizes: number[] = [];
  let leadingTab = false;
  const flush = () => {
    const kept = cells.map((c) => ({ text: c.text.replace(/\s+/g, ' ').trim(), runs: c.runs })).filter((c) => c.text);
    if (kept.length) {
      // style of the left text, like the PDF reader: right-column dates do not dilute it
      const allRuns = kept[0].runs.filter((r) => r.text.trim());
      const chars = allRuns.reduce((n, r) => n + r.text.trim().length, 0) || 1;
      out.push({
        cells: kept,
        size: sizes.length ? Math.max(...sizes) : pSize,
        bold: allRuns.filter((r) => r.bold).reduce((n, r) => n + r.text.trim().length, 0) / chars > 0.6,
        italic: allRuns.filter((r) => r.italic).reduce((n, r) => n + r.text.trim().length, 0) / chars > 0.6,
        leadingTab,
      });
    }
    cells = [{ text: '', runs: [] }];
    sizes = [];
    leadingTab = false;
  };
  for (const r of styled) {
    const parts = r.text.split(/(\t|\n)/);
    for (const part of parts) {
      if (part === '\n') flush();
      else if (part === '\t') {
        if (!cells[cells.length - 1].text.trim() && cells.length === 1) leadingTab = true;
        else cells.push({ text: '', runs: [] });
      } else if (part) {
        const c = cells[cells.length - 1];
        c.text += part;
        const last = c.runs[c.runs.length - 1];
        if (last && last.bold === r.bold && last.italic === r.italic) last.text += part;
        else c.runs.push({ text: part, bold: r.bold, italic: r.italic });
        if (part.trim()) sizes.push(r.size);
      }
    }
  }
  flush();
  return out;
}

export interface DocxExtraction extends ExtractedDoc {
  tables: number;
  textBoxes: number;
  images: number;
  fonts: string[];
  symbols: number;
  multiColumn: boolean;
  headerFooterText: boolean;
  contactInHeader: boolean;
}

const CONTACT_RE = /(@|\+?\d[\d\s().-]{8,}\d|linkedin|github)/i;

export async function extractDocxLines(buffer: Buffer): Promise<DocxExtraction> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw unprocessable('This DOCX file could not be opened. It may be corrupted.');
  }
  const docFile = zip.file('word/document.xml');
  if (!docFile) throw unprocessable('This file is not a valid Word document (.docx).');
  const xml = await docFile.async('string');
  if (xml.length > 15_000_000) throw unprocessable('This document is too complex to process.');
  const stylesXml = (await zip.file('word/styles.xml')?.async('string')) ?? '';
  const { styles, defaultSize } = parseStyles(stylesXml);

  // contact details in the page header are read too, so nothing is lost
  const headerParas: Para[] = [];
  for (const name of Object.keys(zip.files).sort()) {
    if (/^word\/header\d*\.xml$/.test(name)) headerParas.push(...parseParagraphs(await zip.file(name)!.async('string')));
  }
  const headerText = headerParas.flatMap((p) => p.runs.map((r) => r.text)).join(' ').trim();
  const contactInHeader = Boolean(headerText) && CONTACT_RE.test(headerText);
  const body = parseParagraphs(xml);
  const paras = contactInHeader ? [...headerParas, ...body] : body;

  // tables: pair the paragraphs of a row's cells side by side, unless a cell is a layout column
  type Built = { cells: Cell[]; size: number; bold: boolean; italic: boolean; leadingTab: boolean; para: Para };
  const built: Built[] = [];
  for (let i = 0; i < paras.length; ) {
    const p = paras[i];
    if (p.row === undefined) {
      for (const l of paragraphLines(p, styles, defaultSize)) built.push({ ...l, para: p });
      i++;
      continue;
    }
    const row = p.row;
    const inRow: Para[] = [];
    while (i < paras.length && paras[i].row === row) inRow.push(paras[i++]);
    const byCell = new Map<number, Array<ReturnType<typeof paragraphLines>[number] & { para: Para }>>();
    for (const q of inRow) for (const l of paragraphLines(q, styles, defaultSize)) byCell.set(q.cell ?? 0, [...(byCell.get(q.cell ?? 0) ?? []), { ...l, para: q }]);
    const cols = [...byCell.keys()].sort((a, b) => a - b).map((k) => byCell.get(k)!);
    const layoutColumn = cols.length >= 2 && cols.some((c) => c.length > 6);
    if (cols.length < 2 || layoutColumn) {
      for (const c of cols) built.push(...c);
      continue;
    }
    const rows = Math.max(...cols.map((c) => c.length));
    for (let k = 0; k < rows; k++) {
      const parts = cols.map((c) => c[k]).filter(Boolean);
      const first = parts[0];
      // the first non-empty cell is the left text; the others are right-column cells
      built.push({ ...first, cells: parts.flatMap((x) => x.cells), size: Math.max(...parts.map((x) => x.size)), bold: first.bold, italic: first.italic });
    }
  }

  const lines: Line[] = [];
  let y = 0;
  for (const b of built) {
    const [first, ...rest] = b.cells;
    let leftText = first.text;
    let runs = first.runs;
    const stripped = stripBulletGlyph(leftText);
    const bullet = b.para.list || Boolean(resolve(styles, b.para.style, 'list')) || Boolean(stripped);
    if (stripped) {
      leftText = stripped.rest;
      let toDrop = first.text.length - first.text.trimStart().length + stripped.glyph.length;
      runs = runs
        .map((r) => {
          if (toDrop <= 0) return r;
          const cut = Math.min(toDrop, r.text.length);
          toDrop -= cut;
          return { ...r, text: r.text.slice(cut) };
        })
        .filter((r) => r.text);
      if (runs[0]) runs[0] = { ...runs[0], text: runs[0].text.replace(/^\s+/, '') };
    }
    const rightParts = rest.map((c) => c.text);
    const lead = runs.find((r) => r.text.trim());
    const heading = Boolean(resolve(styles, b.para.style, 'heading'));
    const x = b.para.indentPt + (b.leadingTab ? 36 : 0) + (bullet ? 18 : 0);
    y += b.size * 1.2;
    lines.push({
      text: [leftText, ...rightParts].join('   '),
      leftText,
      rightText: rightParts.join(' '),
      rightParts,
      runs,
      x,
      glyphX: bullet ? x - 10 : null,
      y,
      fontSize: b.size,
      bold: b.bold,
      leadBold: Boolean(lead?.bold),
      italic: b.italic,
      page: 1,
      startsWithBulletGlyph: bullet,
      indent: 0,
      block: 1,
      gapAbove: Infinity,
      hardBreak: true,
      headingStyle: heading || b.para.borderBelow,
      x1: x + leftText.length * b.size * 0.5,
      columnLeft: 0,
      columnRight: 468,
    });
  }
  finishLines(lines);

  const fonts = [...new Set([...xml.matchAll(/w:rFonts[^>]*w:ascii="([^"]+)"/g)].map((m) => m[1]))];
  const numCols = Math.max(1, ...[...xml.matchAll(/<w:cols[^>]*w:num="(\d+)"/g)].map((m) => Number(m[1])));
  const tables = (xml.match(/<w:tbl>/g) ?? []).length;
  const tableText = tables ? (xml.slice(xml.indexOf('<w:tbl>'), xml.lastIndexOf('</w:tbl>')).match(/<w:t[^>]*>[^<]*/g) ?? []).join('').length : 0;
  const allText = lines.map((l) => l.text).join('\n');
  return {
    lines,
    source: 'docx',
    pages: 1,
    pagesWithoutText: [],
    notes: [],
    tables,
    textBoxes: (xml.match(/<w:txbxContent/g) ?? []).length,
    images: (xml.match(/<pic:pic\b/g) ?? []).length + (xml.match(/<v:imagedata\b/g) ?? []).length,
    fonts,
    symbols: (xml.match(/<w:sym\b/g) ?? []).length,
    multiColumn: numCols > 1 || (tables > 0 && (xml.match(/<w:gridCol\b/g) ?? []).length >= 2 && tableText > allText.length * 0.5),
    headerFooterText: headerParas.length > 0,
    contactInHeader,
  };
}
