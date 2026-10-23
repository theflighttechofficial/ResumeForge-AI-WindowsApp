import type { ResumeDocument } from '../schema/resume';
import type {
  BulletInsight,
  ExportValidationResult,
  FormattingCheck,
  FormattingSignals,
  JobIntelligence,
  JobMatchReport,
  KeywordMatch,
  LengthReport,
  ReadinessReport,
  RedundancyReport,
  ScoreSet,
  SectionStatus,
  SummaryInsight,
} from '../schema/analysis';
import { detectStuffing, evaluateReadiness, READINESS_WEIGHTS } from './readiness';

/** Kept for backwards compatibility: the readiness category weights. */
export const SCORE_WEIGHTS = READINESS_WEIGHTS;

export interface ScoreInputs {
  doc: ResumeDocument;
  structure: SectionStatus[];
  formatting: { checks: FormattingCheck[]; score: number };
  bullets: BulletInsight[];
  redundancy: RedundancyReport;
  length: LengthReport;
  summary: SummaryInsight;
  match: JobMatchReport | null;
  keywords: KeywordMatch[];
  job: JobIntelligence | null;
  signals: FormattingSignals;
  exportValidation?: ExportValidationResult | null;
  studentMode?: boolean;
  jobContext?: { company?: string; role?: string } | null;
}

/**
 * Resume Quality (0–100): how well the resume reads to a human, independent of
 * ATS parsing and keyword matching. Keyword stuffing lowers it sharply, so a
 * resume cannot "win" on keywords while reading badly.
 */
export function computeQuality(i: Pick<ScoreInputs, 'doc' | 'bullets' | 'summary' | 'redundancy' | 'length'>): number {
  const b = i.bullets;
  const bulletAvg = b.length ? b.reduce((s, x) => s + x.score, 0) / b.length : 40;
  const summaryQ = !i.summary.present ? 30 : Math.max(20, 100 - i.summary.issues.length * 20);
  const redundancyQ = Math.max(0, 100 - i.redundancy.verbCounts.length * 10 - i.redundancy.duplicateBullets.length * 12 - i.redundancy.repeatedPhrases.length * 5 - i.redundancy.repeatedSkills.length * 3);
  const lengthQ = i.length.status === 'good' ? 100 : 65;
  const stuffing = detectStuffing(i.doc);
  const q = bulletAvg * 0.5 + summaryQ * 0.2 + redundancyQ * 0.15 + lengthQ * 0.15 - (stuffing.flagged ? 20 : 0);
  return Math.max(0, Math.round(q));
}

export function computeScores(i: ScoreInputs): { scores: ScoreSet; readiness: ReadinessReport } {
  const quality = computeQuality(i);
  const readiness = evaluateReadiness({ ...i, quality });
  const jobMatch = i.match ? i.match.overall : null;
  const formatting = i.formatting.score;
  const overall = jobMatch !== null ? Math.round(readiness.score * 0.4 + quality * 0.3 + jobMatch * 0.3) : Math.round(readiness.score * 0.6 + quality * 0.4);
  return {
    readiness,
    scores: {
      mode: jobMatch !== null ? 'job' : 'baseline',
      ats: readiness.score,
      atsComponents: readiness.categories,
      contentQuality: quality,
      jobMatch,
      formatting,
      overall,
      status: readiness.status,
      ready: readiness.ready,
    },
  };
}
