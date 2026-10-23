import type { ResumeDocument } from '../schema/resume';
import type { AnalysisReport, FixPlan, Severity, Suggestion, SuggestionImpact } from '../schema/analysis';
import { AUTO_APPLICABLE_CLASSES } from '../schema/analysis';
import { analyzeResume, type AnalyzeOptions } from './analyze';
import { applyPatch } from './apply';
import { skillBucket, lookupTerm } from './taxonomy';

/**
 * Measured impact of every recommendation.
 *
 * Instead of guessing which advice matters most, each change that can be applied is
 * applied to a copy of the resume and the copy is scored again with the same engine,
 * job description and export validation. The difference is the change's real effect
 * on ATS Readiness, Resume Quality and Job Match.
 *
 * Missing job keywords cannot be applied (the app never adds a skill you have not
 * shown), so their effect is simulated and labelled "potential — only if you have it".
 */

const SEVERITY_WEIGHT: Record<Severity, number> = { critical: 40, high: 25, medium: 12, low: 5, info: 0 };
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Overall score before rounding. The displayed overall is a whole number, so a change that
 * lifts quality by one point would otherwise look like "+0" and never be recommended.
 */
export function preciseOverall(r: AnalysisReport): number {
  const s = r.scores;
  return s.jobMatch !== null ? s.ats * 0.4 + s.contentQuality * 0.3 + s.jobMatch * 0.3 : s.ats * 0.6 + s.contentQuality * 0.4;
}

/** Score change between two analyses of the same resume (before / after one change). */
export function impactBetween(base: AnalysisReport, next: AnalysisReport, kind: SuggestionImpact['kind'] = 'measured'): SuggestionImpact {
  return {
    kind,
    ats: round1(next.scores.ats - base.scores.ats),
    quality: round1(next.scores.contentQuality - base.scores.contentQuality),
    match: base.scores.jobMatch === null || next.scores.jobMatch === null ? null : round1(next.scores.jobMatch - base.scores.jobMatch),
    overall: round1(preciseOverall(next) - preciseOverall(base)),
    unlocksReady: !base.readiness.ready && next.readiness.ready,
  };
}
const delta = impactBetween;

const isMissingKeyword = (s: Suggestion) => s.type === 'keyword' && !s.patch && s.truthStatus === 'UNSUPPORTED' && /^Missing keyword: /.test(s.title);

/**
 * Higher = do this first. Real, measured gains dominate; severity breaks ties. Advice that
 * only helps if the user really has a skill ("potential") ranks below changes that can be
 * made from what the resume already says.
 */
export function priorityOf(s: Suggestion): number {
  const i = s.impact;
  let p = SEVERITY_WEIGHT[s.severity] * (i?.kind === 'potential' ? 0.6 : 1);
  if (i) {
    const gain = Math.max(0, i.overall) * 3 + Math.max(0, i.ats) * 2 + Math.max(0, i.match ?? 0) + Math.max(0, i.quality) * 0.5;
    p += i.kind === 'potential' ? gain * 0.5 : gain;
    if (i.unlocksReady) p += 30;
    if (i.overall < 0) p -= 20;
  }
  return Math.round(p * 10) / 10;
}

export interface ImpactOptions extends AnalyzeOptions {
  /** limit the work for very long suggestion lists */
  maxMeasured?: number;
}

/**
 * Adds `impact` and `priority` to each suggestion, removes one-click patches that would
 * lower the score, orders suggestions by priority, and builds a step-by-step fix plan.
 */
export function measureImpact(doc: ResumeDocument, report: AnalysisReport, opts: ImpactOptions = {}): AnalysisReport {
  const base = report;
  const max = opts.maxMeasured ?? 40;
  let measured = 0;
  const out: Suggestion[] = report.suggestions.map((s) => ({ ...s }));

  for (const s of out) {
    if (measured >= max) break;
    if (s.patch) {
      const r = applyPatch(doc, s.patch, undefined, s.claimClass);
      if (!r.applied) continue;
      measured++;
      s.impact = delta(base, analyzeResume(r.doc, opts), 'measured');
      // a "fix" that makes the resume score worse is not offered as a one-click change
      if (s.impact.overall < 0 && s.impact.ats <= 0 && s.impact.quality <= 0) {
        s.patch = undefined;
        s.truthReasons = [...(s.truthReasons ?? []), 'Applying this exact change would lower your scores, so it is shown as advice only.'];
      }
    } else if (isMissingKeyword(s)) {
      const term = s.title.replace(/^Missing keyword: /, '');
      const t = lookupTerm(term);
      const bucket = t ? skillBucket(t.category) : 'technical';
      const r = applyPatch(doc, { op: 'add_skills', target: { section: 'skills', field: bucket }, value: [t?.canonical ?? term], bucket });
      if (!r.applied) continue;
      measured++;
      s.impact = delta(base, analyzeResume(r.doc, opts), 'potential');
    }
  }
  for (const s of out) s.priority = priorityOf(s);
  out.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  return { ...report, suggestions: out, fixPlan: buildFixPlan(doc, base, out, opts) };
}

/**
 * Greedy plan over the verified one-click fixes: apply the biggest measured gain first,
 * re-score, and keep a step only if nothing goes down. Shows exactly where the resume
 * lands after each step.
 */
export function buildFixPlan(doc: ResumeDocument, base: AnalysisReport, suggestions: Suggestion[], opts: AnalyzeOptions = {}): FixPlan {
  const candidates = suggestions
    .filter((s) => s.patch && s.impact && s.impact.kind === 'measured' && s.impact.overall > 0 && s.impact.ats >= 0 && s.impact.quality >= 0 && s.claimClass && AUTO_APPLICABLE_CLASSES.includes(s.claimClass))
    .sort((a, b) => (b.impact!.overall + b.impact!.ats) - (a.impact!.overall + a.impact!.ats));
  let working = doc;
  let current = base;
  const steps: FixPlan['steps'] = [];
  for (const s of candidates.slice(0, 15)) {
    const r = applyPatch(working, s.patch!, undefined, s.claimClass);
    if (!r.applied) continue;
    const next = analyzeResume(r.doc, opts);
    // keep a step only if nothing goes down and something goes up
    const worse = next.scores.ats < current.scores.ats || next.scores.contentQuality < current.scores.contentQuality || (next.scores.jobMatch ?? 0) < (current.scores.jobMatch ?? 0);
    if (worse || preciseOverall(next) <= preciseOverall(current) + 0.05) continue;
    steps.push({ suggestionId: s.id, title: s.title, ats: next.scores.ats, overall: next.scores.overall, quality: next.scores.contentQuality, match: next.scores.jobMatch, ready: next.readiness.ready });
    working = r.doc;
    current = next;
  }
  const potential = suggestions.filter((s) => s.impact?.kind === 'potential' && s.impact.overall > 0).slice(0, 5).map((s) => ({ suggestionId: s.id, title: s.title, overall: s.impact!.overall, match: s.impact!.match }));
  return {
    start: { ats: base.scores.ats, overall: base.scores.overall, quality: base.scores.contentQuality, match: base.scores.jobMatch, ready: base.readiness.ready },
    end: { ats: current.scores.ats, overall: current.scores.overall, quality: current.scores.contentQuality, match: current.scores.jobMatch, ready: current.readiness.ready },
    steps,
    potential,
  };
}
