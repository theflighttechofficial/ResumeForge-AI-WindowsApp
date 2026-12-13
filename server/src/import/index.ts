/**
 * Deterministic resume importer: file -> lines -> sections -> entries -> fields,
 * then the fidelity guard. No AI is involved. See types.ts for the pipeline overview.
 */
import { buildDocument, type BuildOverrides, type BuildResult } from './build';
import { extractDocxLines, type DocxExtraction } from './extract/docx';
import { extractPdfLines, type PdfExtraction } from './extract/pdf';
import { extractTxtLines } from './extract/txt';
import { checkFidelity, type FidelityReport } from './guard';
import type { ExtractedDoc } from './types';

export type ImportKind = 'pdf' | 'docx' | 'txt';

export interface ImportResult extends BuildResult {
  extracted: ExtractedDoc & Partial<PdfExtraction> & Partial<DocxExtraction>;
  fidelity: FidelityReport;
}

export async function extractLines(buffer: Buffer, kind: ImportKind): Promise<ImportResult['extracted']> {
  if (kind === 'pdf') return extractPdfLines(buffer);
  if (kind === 'docx') return extractDocxLines(buffer);
  return extractTxtLines(buffer.toString('utf8'));
}

/** Builds the document from extracted lines and checks it against them. */
export function buildFromLines(extracted: ImportResult['extracted'], overrides?: BuildOverrides): ImportResult {
  const built = buildDocument(extracted.lines, overrides);
  // a PDF's page count is the length the export should keep (DOCX/TXT have no fixed pages)
  if (extracted.source === 'pdf' && extracted.pages > 0) built.document.layout.targetPages = Math.min(10, extracted.pages);
  return { ...built, extracted, fidelity: checkFidelity(extracted.lines, built.headingLines, built.document, built.consumedLabels) };
}

export async function importResume(buffer: Buffer, kind: ImportKind): Promise<ImportResult> {
  return buildFromLines(await extractLines(buffer, kind));
}

export { checkFidelity, type FidelityReport };
