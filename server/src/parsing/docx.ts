import JSZip from 'jszip';
import mammoth from 'mammoth';
import { unprocessable } from '../lib/errors';
import type { ExtractedFile } from './pdf';

const ICON_FONT_RE = /(awesome|icon|symbol|wingding|dingbat|material|webdings)/i;
const DECORATIVE_FONT_RE = /(script|brush|handwrit|comic|chalk|marker|calligraph|stencil)/i;
const CONTACT_RE = /(@|\+?\d[\d\s().-]{8,}\d|linkedin|github)/i;

const decode = (s: string) =>
  s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));

/** HTML from mammoth → plain lines, keeping list items as "• " bullets. */
function htmlToText(html: string): string {
  return decode(
    html
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/(p|h[1-6]|li|tr|div)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    // tabs (tab stops, table cells) separate fields such as a company and a right-aligned location
    .map((l) => l.replace(/\t+/g, '\u0000').replace(/\s+/g, ' ').replace(/\s*\u0000\s*/g, '   ').trim())
    .filter(Boolean)
    .join('\n');
}

const xmlText = (xml: string) => decode((xml.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, '')).join(' ')).trim();

export async function extractDocx(buffer: Buffer): Promise<ExtractedFile> {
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

  let html: string;
  try {
    html = (await mammoth.convertToHtml({ buffer })).value;
  } catch {
    throw unprocessable('This DOCX file could not be read. Try saving it again from Word or Google Docs.');
  }
  let text = htmlToText(html);

  // headers / footers (ATS often skips these — mammoth does too, so we read them separately)
  let headerText = '';
  for (const name of Object.keys(zip.files)) {
    if (/^word\/(header|footer)\d*\.xml$/.test(name)) headerText += ' ' + xmlText(await zip.file(name)!.async('string'));
  }
  headerText = headerText.trim();
  const contactInHeader = Boolean(headerText) && CONTACT_RE.test(headerText);
  if (contactInHeader) text = `${headerText}\n${text}`; // still extract it so the user doesn't lose data

  const fonts = new Set<string>();
  for (const m of xml.matchAll(/w:rFonts[^>]*w:ascii="([^"]+)"/g)) fonts.add(m[1]);
  const fontList = [...fonts];
  const numCols = Math.max(1, ...[...xml.matchAll(/<w:cols[^>]*w:num="(\d+)"/g)].map((m) => Number(m[1])));
  const tables = (xml.match(/<w:tbl>/g) ?? []).length;
  const textBoxes = (xml.match(/<w:txbxContent/g) ?? []).length;
  const images = (xml.match(/<pic:pic\b/g) ?? []).length + (xml.match(/<v:imagedata\b/g) ?? []).length;
  const symbols = (xml.match(/<w:sym\b/g) ?? []).length + (text.match(/[\uE000-\uF8FF]/g) ?? []).length;

  return {
    text: text.replace(/[\uE000-\uF8FF]/g, ' '),
    signals: {
      source: 'docx',
      textLength: text.replace(/\s/g, '').length,
      // section columns, or a layout table with 2+ columns wrapping most of the content
      multiColumn: numCols > 1 || (tables > 0 && (xml.match(/<w:gridCol\b/g) ?? []).length >= 2 && xmlText(xml.slice(xml.indexOf('<w:tbl>'), xml.lastIndexOf('</w:tbl>'))).length > text.length * 0.5),
      tables,
      textBoxes,
      images,
      iconGlyphs: symbols,
      headerFooterText: Boolean(headerText),
      contactInHeader,
      fonts: fontList.slice(0, 12),
      unusualFonts: fontList.filter((f) => ICON_FONT_RE.test(f) || DECORATIVE_FONT_RE.test(f)),
      likelyScanned: text.replace(/\s/g, '').length < 150 && images > 0,
    },
  };
}

export function extractTxt(buffer: Buffer): ExtractedFile {
  const text = buffer.toString('utf8');
  return { text, signals: { source: 'txt', textLength: text.replace(/\s/g, '').length } };
}
