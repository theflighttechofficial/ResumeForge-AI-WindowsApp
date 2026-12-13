import JSZip from 'jszip';
import {
  allSkills,
  CLOUD_PROVIDERS,
  emptyResume,
  sanitizeText,
  type FormattingSignals,
  type LowConfidenceField,
  type ParsedUpload,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { looksLikePromptInjection } from '../ai/runTask';
import { importClassifyTask } from '../ai/tasks';
import { assessParse } from './quality';
import { AIError, AppError, unprocessable, unsupported, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';
import { extractDocx, extractTxt } from './docx';
import { parseResumeText } from './heuristicParser';
import { extractPdf } from './pdf';
import { buildFromLines, importResume, type ImportResult } from '../import';
import type { BuildOverrides } from '../import/build';

export type FileKind = 'pdf' | 'docx' | 'txt';

/** Validates the file by its CONTENT (magic bytes), not just the extension or claimed MIME type. */
export async function detectFileType(buffer: Buffer, fileName: string): Promise<FileKind> {
  if (buffer.length === 0) throw unprocessable('The file is empty.');
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const head = buffer.subarray(0, 8);
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return 'pdf';
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    try {
      const zip = await JSZip.loadAsync(buffer);
      if (zip.file('word/document.xml')) return 'docx';
    } catch {
      throw unprocessable('This file looks like a corrupted DOCX.');
    }
    throw unsupported('Only PDF, DOCX and TXT files are supported.');
  }
  if (head[0] === 0xd0 && head[1] === 0xcf) throw unsupported('Legacy .doc files are not supported. Save the file as .docx or PDF and try again.');
  if (ext === 'txt' || ext === 'md' || ext === 'text') {
    const sample = buffer.subarray(0, 16_384);
    if (sample.includes(0)) throw unsupported('This does not look like a plain-text file.');
    const decoded = sample.toString('utf8');
    const bad = (decoded.match(/\uFFFD/g) ?? []).length;
    if (bad > decoded.length * 0.01) throw unsupported('This text file is not valid UTF-8.');
    return 'txt';
  }
  throw unsupported('Only PDF, DOCX and TXT files are supported.');
}

const AI_CLASSIFY_TIMEOUT_MS = 60_000;

/**
 * "Use AI to help import": the AI answers only the layout questions the rules left open
 * (which header part is the job title, what an unknown heading is). The importer rebuilds
 * the document from those labels, and the result is kept only if it passes the same
 * fidelity guard: no new words and no lower coverage. Otherwise the rules' result stays.
 */
export async function classifyWithAI(base: ImportResult): Promise<{ result: ImportResult; via: string; notice?: string | null; rejected: string[]; changed: boolean }> {
  const { titles, headings } = base.ambiguous;
  if (!titles.length && !headings.length) return { result: base, via: '', rejected: [], changed: false };
  const call = ai().generate(importClassifyTask, { titles, headings });
  const res = await Promise.race([call, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`AI classification took longer than ${AI_CLASSIFY_TIMEOUT_MS / 1000} s`)), AI_CLASSIFY_TIMEOUT_MS))]);
  const known = new Map(titles.map((t) => [t.key, t.parts.length]));
  const headingIdx = new Set(headings.map((h) => h.index));
  const overrides: BuildOverrides = { titlePart: {}, headingKinds: {} };
  for (const t of res.output.titles) if ((known.get(t.key) ?? 0) > t.title) overrides.titlePart![t.key] = t.title;
  for (const h of res.output.headings) if (headingIdx.has(h.index) && h.kind !== 'custom') overrides.headingKinds![h.index] = h.kind;
  const changed = Object.keys(overrides.titlePart!).length + Object.keys(overrides.headingKinds!).length > 0;
  if (!changed) return { result: base, via: res.via, notice: res.notice, rejected: [], changed: false };
  const next = buildFromLines(base.extracted, overrides);
  const rejected: string[] = [];
  if (next.fidelity.newWords.length) rejected.push(`AI classification added words that are not in your file (${next.fidelity.newWords.slice(0, 5).join(', ')})`);
  if (next.fidelity.coverage < base.fidelity.coverage) rejected.push('AI classification left more of your text unplaced than the rules did');
  if (!next.sectionKinds.length) rejected.push('AI classification lost the sections');
  return rejected.length ? { result: base, via: res.via, notice: res.notice, rejected, changed: false } : { result: next, via: res.via, notice: res.notice, rejected, changed: true };
}

const lowConfidenceOf = (r: ImportResult): LowConfidenceField[] =>
  r.confidence.filter((c) => c.confidence < 0.8).map((c) => ({ path: c.path, value: c.value.slice(0, 200), confidence: c.confidence, reason: c.reason }));

export async function parseUpload(buffer: Buffer, fileName: string, opts: { useAI: boolean }): Promise<Omit<ParsedUpload, 'storedFileId'>> {
  const kind = await detectFileType(buffer, fileName);
  let extracted: Awaited<ReturnType<typeof extractPdf>>;
  try {
    extracted = kind === 'pdf' ? await extractPdf(buffer) : kind === 'docx' ? await extractDocx(buffer) : extractTxt(buffer);
  } catch (err) {
    if (err instanceof AppError) throw err;
    // an unexpected reader failure must never surface as a generic server error
    logger.error('resume text extraction failed', { kind, err: String((err as Error)?.message ?? err) });
    throw unprocessable(`This ${kind.toUpperCase()} file could not be read. Save it again from Word or Google Docs (File → Save as / Download) and upload the new copy.`);
  }
  const text = sanitizeText(extracted.text, 60_000);
  const signals: FormattingSignals = extracted.signals;

  if (text.replace(/\s/g, '').length < 80) {
    throw unprocessable(
      signals.likelyScanned
        ? 'We could not find selectable text — this looks like a scanned or image-based resume, which ATS systems also cannot read. Export a text-based PDF or DOCX and try again.'
        : 'This file contains almost no text. Please upload your full resume.',
    );
  }

  // the layout-aware importer reads the file itself (positions, styles, columns); the
  // older text-only parser is the fallback when it finds no sections at all
  let imported: ImportResult | null = null;
  try {
    imported = await importResume(buffer, kind);
    if (!imported.sectionKinds.length) imported = null;
  } catch (err) {
    if (err instanceof AppError) throw err;
    logger.error('layout-aware import failed, using the text parser', { kind, err: String((err as Error)?.message ?? err) });
  }
  let rules: ReturnType<typeof parseResumeText>;
  try {
    const text_ = parseResumeText(text);
    rules = imported
      ? { ...text_, document: imported.document, warnings: [...imported.notes, ...(imported.extracted.notes ?? [])] }
      : text_;
  } catch (err) {
    // a reader bug must not lose the upload: hand over an empty draft for the user to fill in
    logger.error('rule-based parse failed', { err: String((err as Error)?.message ?? err) });
    rules = { document: imported?.document ?? emptyResume(), headings: { standard: [], nonStandard: [] }, sectionsFound: {}, warnings: imported ? [] : ['Your resume text was read, but its sections could not be separated automatically. Please fill in the fields below.'] };
  }
  signals.standardHeadings = rules.headings.standard;
  signals.nonStandardHeadings = rules.headings.nonStandard;
  const warnings = [...rules.warnings];
  let document = rules.document;
  let aiUsed = false;
  let parsedBy: ParsedUpload['parsedBy'] = 'rules';
  let cloudProvider: string | null = null;
  let rejected: string[] = [];

  if (looksLikePromptInjection(text)) warnings.push('Your file contains text that looks like instructions to an AI (for example "ignore previous instructions"). It was treated as plain resume text and never followed — consider removing it.');
  if (opts.useAI && imported) {
    try {
      const c = await classifyWithAI(imported);
      if (c.notice) warnings.push(c.notice);
      rejected = c.rejected;
      if (c.rejected.length) warnings.push('The AI suggestions did not pass the fidelity check, so the rule-based result was kept.');
      if (c.changed) {
        imported = c.result;
        document = c.result.document;
        aiUsed = true;
        parsedBy = c.via === 'local' ? 'local-ai' : 'cloud';
        cloudProvider = c.via === 'local' || !c.via ? null : CLOUD_PROVIDERS[c.via as keyof typeof CLOUD_PROVIDERS]?.label ?? null;
      }
    } catch (err) {
      logger.warn('AI import classification failed, using the rules', { err: String((err as Error).message) });
      warnings.push(`${err instanceof AIError ? userMessageForAI(err.kind) : 'The AI check did not finish.'} The rule-based result was used.`);
    }
  }
  if (imported) {
    const f = imported.fidelity;
    if (f.unplacedLines.length) warnings.push(`${f.sourceTokens - f.placedTokens} word(s) from your file were not placed in any field. They are listed under "Unplaced text" — copy them where they belong.`);
    if (f.newWords.length) warnings.push(`The result contains word(s) your file does not have: ${f.newWords.slice(0, 5).join(', ')}.`);
  }
  const quality = assessParse(document, signals, warnings);
  if (quality.score < 75) warnings.push(`Some parts may not have been read correctly (${quality.issues.slice(0, 3).join('; ')}). Please review them before saving.`);

  const d = document;
  const sections = [
    { key: 'contact', label: 'Contact information', found: Boolean(d.personal.email || d.personal.phone) },
    { key: 'education', label: 'Education', found: d.education.length > 0, count: d.education.length },
    { key: 'experience', label: 'Experience', found: d.experience.length > 0, count: d.experience.length },
    { key: 'internships', label: 'Internships', found: d.internships.length > 0, count: d.internships.length },
    { key: 'skills', label: 'Skills', found: allSkills(d).length > 0, count: allSkills(d).length },
    { key: 'projects', label: 'Projects', found: d.projects.length > 0, count: d.projects.length },
    { key: 'certifications', label: 'Certifications', found: d.certifications.length > 0, count: d.certifications.length },
    { key: 'achievements', label: 'Achievements', found: d.achievements.length > 0, count: d.achievements.length },
    ...(['research', 'hackathons', 'openSource', 'leadership'] as const).filter((k) => d[k].length).map((k) => ({ key: k, label: { research: 'Research', hackathons: 'Hackathons', openSource: 'Open source', leadership: 'Leadership' }[k], found: true, count: d[k].length })),
    ...(d.coursework.length ? [{ key: 'coursework', label: 'Relevant coursework', found: true, count: d.coursework.length }] : []),
    { key: 'structure', label: 'Resume structure', found: (signals.standardHeadings?.length ?? 0) >= 2 },
  ];

  return {
    fileName: fileName.replace(/[^\w.\- ()]/g, '_').slice(0, 120),
    fileType: kind,
    document,
    signals,
    text: text.slice(0, 20_000),
    sections,
    warnings,
    aiUsed,
    parsedBy,
    cloudProvider,
    quality,
    droppedByVerification: rejected.slice(0, 30),
    fidelity: imported
      ? { sourceTokens: imported.fidelity.sourceTokens, placedTokens: imported.fidelity.placedTokens, coverage: imported.fidelity.coverage, unplacedLines: imported.fidelity.unplacedLines.slice(0, 60), newWords: imported.fidelity.newWords.slice(0, 60) }
      : null,
    lowConfidence: imported ? lowConfidenceOf(imported).slice(0, 60) : [],
  };
}
