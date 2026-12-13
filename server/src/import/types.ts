/**
 * Shared types of the deterministic resume importer.
 *
 * Pipeline: extract (PDF / DOCX / TXT) -> Line[] -> sections -> entries -> fields
 * -> ResumeDocument, then the fidelity guard checks that nothing was dropped or added.
 */

/** A run of text with one style, as it appears inside a line. */
export interface Run {
  text: string;
  bold: boolean;
  italic: boolean;
}

/** One visual line of the source document. */
export interface Line {
  /** leftText and rightText joined: everything on the line, in reading order */
  text: string;
  /** the text left of a large gap (without the bullet glyph) */
  leftText: string;
  /** right-column text (dates, locations, links), joined with single spaces */
  rightText: string;
  /** right-column text as separate cells (one per column break) */
  rightParts: string[];
  /** styled runs of leftText */
  runs: Run[];
  /** x where the text starts (after the bullet glyph), in points */
  x: number;
  /** x of the bullet glyph, when there is one */
  glyphX: number | null;
  /** top-down position over the whole document, in points */
  y: number;
  fontSize: number;
  /** most characters are bold */
  bold: boolean;
  /** the first run of the line is bold */
  leadBold: boolean;
  italic: boolean;
  page: number;
  startsWithBulletGlyph: boolean;
  /** x relative to the left edge of the text column */
  indent: number;
  /** column / band id: lines in different blocks are never joined */
  block: number;
  /** vertical distance to the previous line of the same block (Infinity at a block start) */
  gapAbove: number;
  /** a DOCX paragraph or a TXT line that cannot be a wrapped continuation of the previous line */
  hardBreak: boolean;
  /** a heading style (DOCX Heading/Title) or a rule drawn under the line */
  headingStyle: boolean;
  /** right edge of the left text, and of the text column */
  x1: number;
  columnRight: number;
  columnLeft: number;
}

export interface ExtractedDoc {
  lines: Line[];
  source: 'pdf' | 'docx' | 'txt';
  pages: number;
  /** pages that had no text layer (OCR would be needed) */
  pagesWithoutText: number[];
  notes: string[];
}

export type SectionKind =
  | 'summary'
  | 'experience'
  | 'internships'
  | 'education'
  | 'projects'
  | 'skills'
  | 'certifications'
  | 'achievements'
  | 'research'
  | 'volunteering'
  | 'leadership'
  | 'hackathons'
  | 'openSource'
  | 'coursework'
  | 'contact'
  | 'custom';

export interface Section {
  kind: SectionKind;
  /** the heading as written (letter spacing collapsed) */
  title: string;
  /** index of the heading line in the extracted lines, -1 for the header block */
  headingIndex: number;
  lines: Line[];
  /** how sure we are this is a section heading (0-1) */
  confidence: number;
}

/** A logical line: wrapped lines joined back together. */
export interface LogicalLine {
  text: string;
  leftText: string;
  rightText: string;
  rightParts: string[];
  runs: Run[];
  bullet: boolean;
  bold: boolean;
  leadBold: boolean;
  italic: boolean;
  x: number;
  glyphX: number | null;
  indent: number;
  fontSize: number;
  source: Line[];
}

export interface FieldConfidence {
  /** `section:itemIndex:field`, e.g. `experience:0:company` */
  path: string;
  value: string;
  confidence: number;
  reason: string;
}
