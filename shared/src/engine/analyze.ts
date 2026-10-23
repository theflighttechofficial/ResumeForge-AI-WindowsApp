import { ResumeDocumentSchema, type ResumeDocument } from '../schema/resume';
import type { AnalysisReport, ExportValidationResult, FormattingSignals, JobIntelligence } from '../schema/analysis';
import { analyzeBullets, analyzeLength, analyzeRedundancy, analyzeStructure, analyzeSummary, formattingChecks } from './resumeAnalyzer';
import { matchResumeToJob } from './matcher';
import { computeScores } from './scoring';
import { buildRuleSuggestions } from './suggestions';

export const ENGINE_VERSION = '2.0.0';

export interface AnalyzeOptions {
  job?: JobIntelligence | null;
  signals?: FormattingSignals;
  now?: Date;
  /** result of re-reading the exported PDF (server-side); makes Parsing Compatibility measured, not estimated */
  exportValidation?: ExportValidationResult | null;
  /** Student / fresh graduate mode. Default: auto-detected from the resume. */
  studentMode?: boolean;
  /** company/role the user is applying to (context only — never invents employer ATS rules) */
  jobContext?: { company?: string; role?: string } | null;
}

/**
 * Runs the full deterministic analysis. Pure and synchronous — safe to call in the
 * browser for live feedback and on the server for persisted, authoritative reports.
 */
export function analyzeResume(input: ResumeDocument, opts: AnalyzeOptions = {}): AnalysisReport {
  const doc = ResumeDocumentSchema.parse(input);
  const now = opts.now ?? new Date();
  const signals = opts.signals ?? { source: 'builder' as const };
  const bullets = analyzeBullets(doc);
  const redundancy = analyzeRedundancy(doc, bullets);
  const length = analyzeLength(doc, now);
  const summary = analyzeSummary(doc);
  const structure = analyzeStructure(doc, length.experienceLevel);
  const formatting = formattingChecks(doc, signals);
  const job = opts.job ?? null;
  const matched = job ? matchResumeToJob(doc, job, now) : null;
  const keywords = matched?.keywords ?? [];
  const match = matched?.report ?? null;

  const { scores, readiness } = computeScores({
    doc, structure, formatting, bullets, redundancy, length, summary, match, keywords, job, signals,
    exportValidation: opts.exportValidation, studentMode: opts.studentMode, jobContext: opts.jobContext,
  });
  const suggestions = buildRuleSuggestions({ doc, structure, formatting: formatting.checks, bullets, redundancy, length, summary, keywords, match, job, studentMode: readiness.studentMode });

  return {
    engineVersion: ENGINE_VERSION,
    createdAt: now.toISOString(),
    scores,
    structure,
    formatting: formatting.checks,
    bullets,
    redundancy,
    length,
    summary,
    keywords,
    match,
    job,
    suggestions,
    readiness,
  };
}
