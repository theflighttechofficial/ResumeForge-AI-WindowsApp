import PDFDocument from 'pdfkit';
import { buildRenderModel, headingText, type RenderEntry, type ResumeDocument } from '@resumeforge/shared';

/**
 * ATS-friendly PDF: real selectable text, standard PDF fonts (Helvetica / Times),
 * a single column in logical reading order, no images, tables, icons or text boxes.
 */

// Characters representable in the standard fonts' WinAnsi encoding.
const WIN_ANSI_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
function toWinAnsi(s: string): string {
  return s
    .replace(/₹\s?/g, 'Rs. ')
    .replace(/[\u2010-\u2012]/g, '-')
    .replace(/[•\u25CF\u25AA\u25E6\u2023\u2043]/g, '•')
    .replace(/[^\x20-\x7E\u00A0-\u00FF]/g, (c) => {
      if (WIN_ANSI_EXTRA.includes(c)) return c;
      const base = c.normalize('NFKD').replace(/[\u0300-\u036F]/g, '');
      return /^[\x20-\x7E]+$/.test(base) ? base : '';
    });
}

interface Fonts { regular: string; bold: string; italic: string }

/**
 * Tightening steps used to keep an export within the imported file's page count.
 * Step 0 is the template as designed; later steps narrow the margins (never below
 * 0.5 in), then shrink spacing and type (body text 9 pt at least; 8.5 pt as the last resort).
 */
interface FitStep { space: number; type: number; maxMargin: number; minBase: number }
const FIT_STEPS: FitStep[] = [
  { space: 1, type: 0, maxMargin: Infinity, minBase: 9 },
  { space: 1, type: 0, maxMargin: 36, minBase: 9 },
  { space: 0.8, type: 0, maxMargin: 36, minBase: 9 },
  { space: 0.65, type: -0.5, maxMargin: 36, minBase: 9 },
  { space: 0.5, type: -1, maxMargin: 36, minBase: 9 },
  { space: 0.4, type: -1.5, maxMargin: 36, minBase: 9 },
  { space: 0.3, type: -2, maxMargin: 36, minBase: 8.5 },
];

/**
 * Renders the PDF. When the document has a target page count (the page count of the file
 * it was imported from), spacing and then type size are tightened step by step until the
 * export fits, so a one-page resume stays one page.
 */
export async function renderResumePdf(doc: ResumeDocument): Promise<Buffer> {
  const target = doc.layout.targetPages ?? null;
  let out = await renderAt(doc, FIT_STEPS[0]);
  if (!target || out.pages <= target) return out.buffer;
  for (const step of FIT_STEPS.slice(1)) {
    out = await renderAt(doc, step);
    if (out.pages <= target) break;
  }
  return out.buffer;
}

/** Page count of a resume export at the template's own spacing (no fitting). */
export async function exportPageCount(doc: ResumeDocument): Promise<number> {
  return (await renderAt(doc, FIT_STEPS[0])).pages;
}

async function renderAt(doc: ResumeDocument, step: FitStep): Promise<{ buffer: Buffer; pages: number }> {
  const model = buildRenderModel(doc);
  const spec = model.template;
  const t = {
    ...spec,
    baseSize: Math.max(step.minBase, spec.baseSize + step.type),
    nameSize: spec.nameSize + step.type * 2,
    headingSize: Math.max(9.5, spec.headingSize + step.type),
    lineGap: spec.lineGap * step.space,
    sectionGap: spec.sectionGap * step.space,
  };
  const gap = (n: number) => n * step.space;
  const fonts: Fonts = t.font === 'Times'
    ? { regular: 'Times-Roman', bold: 'Times-Bold', italic: 'Times-Italic' }
    : { regular: 'Helvetica', bold: 'Helvetica-Bold', italic: 'Helvetica-Oblique' };
  const margin = Math.min(model.margin, step.maxMargin);
  const pdf = new PDFDocument({
    size: model.paper === 'LETTER' ? 'LETTER' : 'A4',
    margins: { top: Math.max(30, margin - 8), bottom: Math.max(30, margin - 8), left: margin, right: margin },
    pdfVersion: '1.7',
    lang: 'en-US',
    displayTitle: true,
    info: { Title: `${model.name || 'Resume'} — Resume`, Author: model.name || 'ResumeForge AI user', Creator: 'ResumeForge AI', Producer: 'ResumeForge AI', Subject: 'Resume' },
    bufferPages: false,
  });
  const chunks: Buffer[] = [];
  let pages = 1;
  pdf.on('pageAdded', () => { pages++; });
  pdf.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<void>((resolve, reject) => {
    pdf.on('end', () => resolve());
    pdf.on('error', reject);
  });

  const W = pdf.page.width - margin * 2;
  const left = margin;
  const base = t.baseSize;
  const ink = '#111111';
  const muted = '#444444';
  const bottomLimit = () => pdf.page.height - pdf.page.margins.bottom;
  const ensure = (h: number) => { if (pdf.y + h > bottomLimit()) pdf.addPage(); };

  // ---- Header -----------------------------------------------------------------
  if (model.name) {
    pdf.font(fonts.bold).fontSize(t.nameSize).fillColor(ink).text(toWinAnsi(model.name), left, pdf.y, { width: W, align: t.nameAlign });
  }
  if (model.headline) {
    pdf.moveDown(0.1).font(fonts.regular).fontSize(base + 1.5).fillColor(muted).text(toWinAnsi(model.headline), { width: W, align: t.nameAlign });
  }
  if (model.contact.length) {
    // wrap between items, never inside an email or URL
    pdf.moveDown(0.25).font(fonts.regular).fontSize(base - 0.5).fillColor(muted);
    const sep = '  |  ';
    const rows: string[] = [];
    let row = '';
    for (const item of model.contact.map(toWinAnsi)) {
      const next = row ? row + sep + item : item;
      if (row && pdf.widthOfString(next) > W) { rows.push(row); row = item; } else row = next;
    }
    if (row) rows.push(row);
    for (const r of rows) pdf.text(r, left, pdf.y, { width: W, align: t.nameAlign, lineGap: t.lineGap });
  }

  // ---- Sections -------------------------------------------------------------------
  const sectionHeading = (title: string) => {
    ensure(base * 5);
    pdf.y += t.sectionGap;
    pdf.font(fonts.bold).fontSize(t.headingSize).fillColor(t.accent).text(toWinAnsi(headingText(title, t)), left, pdf.y, { width: W, characterSpacing: t.headingCase === 'upper' ? 0.6 : 0 });
    if (t.headingRule) {
      const y = pdf.y + 1.5;
      pdf.moveTo(left, y).lineTo(left + W, y).lineWidth(0.6).strokeColor('#9a9a9a').stroke();
      pdf.y = y + gap(4);
    } else {
      pdf.y += gap(3);
    }
    pdf.fillColor(ink);
  };

  const bullets = (items: string[]) => {
    for (const b of items) {
      const text = toWinAnsi(b);
      const h = pdf.font(fonts.regular).fontSize(base).heightOfString(text, { width: W - 12, lineGap: t.lineGap });
      ensure(h + 2);
      const y = pdf.y;
      pdf.font(fonts.regular).fontSize(base).fillColor(ink).text('•', left + 2, y, { width: 10, lineBreak: false });
      pdf.text(text, left + 12, y, { width: W - 12, lineGap: t.lineGap });
      pdf.y += gap(1);
    }
  };

  /** One row: left text (bold heading + regular rest, or italic) and right-aligned text that never overlaps it. */
  const row = (runs: Array<{ text: string; font: string; size: number; color?: string }>, right: string, rightFont: string, rightSize: number) => {
    const y = pdf.y;
    const rightText = toWinAnsi(right);
    pdf.font(rightFont).fontSize(rightSize);
    const rightW = rightText ? pdf.widthOfString(rightText) + 8 : 0;
    const parts = runs.filter((r) => r.text);
    parts.forEach((r, i) => {
      pdf.font(r.font).fontSize(r.size).fillColor(r.color ?? ink);
      const opts = { width: W - rightW, continued: i < parts.length - 1, lineGap: t.lineGap };
      if (i === 0) pdf.text(toWinAnsi(r.text), left, y, opts);
      else pdf.text(toWinAnsi(r.text), opts);
    });
    const afterLeft = parts.length ? pdf.y : y;
    if (rightText) pdf.font(rightFont).fontSize(rightSize).fillColor(muted).text(rightText, left + W - rightW, y + 0.5, { width: rightW, align: 'right', lineBreak: false });
    pdf.y = Math.max(afterLeft, y + rightSize + t.lineGap);
    pdf.fillColor(ink);
  };

  const renderEntry = (e: RenderEntry) => {
    ensure(base * 4);
    // heading | sub .......... right   (wraps before the right column)
    row([{ text: e.heading, font: fonts.bold, size: base + 0.5 }, { text: e.sub ? ` | ${e.sub}` : '', font: fonts.regular, size: base + 0.5 }], e.right, fonts.regular, base);
    // line 2 (italic) ......... right 2
    if (e.line2 || e.right2) row([{ text: e.line2, font: fonts.italic, size: base - 0.5, color: muted }], e.right2, fonts.italic, base - 0.5);
    if (e.meta) pdf.font(fonts.italic).fontSize(base - 0.5).fillColor(muted).text(toWinAnsi(e.meta), left, pdf.y, { width: W, lineGap: t.lineGap }).fillColor(ink);
    if (e.description) pdf.font(fonts.regular).fontSize(base).text(toWinAnsi(e.description), left, pdf.y + gap(1), { width: W, lineGap: t.lineGap });
    pdf.y += gap(2);
    bullets(e.bullets);
    pdf.y += gap(3);
  };

  for (const section of model.sections) {
    if (section.title) sectionHeading(section.title);
    else pdf.y += t.sectionGap;
    for (const item of section.items) {
      switch (item.kind) {
        case 'text':
          pdf.font(fonts.regular).fontSize(base).fillColor(ink).text(toWinAnsi(item.text), left, pdf.y, { width: W, lineGap: t.lineGap, align: 'left' });
          break;
        case 'kv': {
          ensure(base * 2);
          pdf.font(fonts.bold).fontSize(base).fillColor(ink).text(`${toWinAnsi(item.label)}: `, left, pdf.y, { width: W, continued: true, lineGap: t.lineGap });
          pdf.font(fonts.regular).text(toWinAnsi(item.value), { lineGap: t.lineGap });
          pdf.y += gap(1);
          break;
        }
        case 'bullets':
          bullets(item.items);
          break;
        case 'entry':
          renderEntry(item);
          break;
      }
    }
  }

  pdf.end();
  await done;
  return { buffer: Buffer.concat(chunks), pages };
}
