import {
  analyzeResume,
  applyPatch,
  bulletFragments,
  extractMetrics,
  hashId,
  measureImpact,
  impactBetween,
  resumeFragments,
  resumeToText,
  verifyRewrite,
  type AnalysisReport,
  type EvidenceResult,
  type JobIntelligence,
  type ResumeDocument,
  type ReviewAction,
  type ReviewResult,
  type SuggestionImpact,
} from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { evidenceMatcherTask, resumeReviewTask } from '../ai/tasks';
import { badRequest } from '../lib/errors';
import type { Repository } from '../repositories/types';
import { itemContext, resumeFacts } from './assistService';
import { resolveJob } from './analysisService';

const IMPORTANCE_ORDER = { critical: 0, important: 1, nice: 2 } as const;

const EVIDENCE_DISCLAIMER =
  'Semantic evidence is an explanation from your AI model. It never changes your ATS Readiness or Job Match score, which are calculated by deterministic rules.';
const REVIEW_DISCLAIMER =
  'This review was written by your AI model and checked line by line by the app. It is advice, not a guarantee of how any employer screens resumes. Scores come from deterministic rules; each rewrite shows its measured effect.';

/**
 * Semantic evidence matching: for each job requirement, the local AI says whether
 * the resume shows it, and cites resume fragments. Citations are checked against the
 * fragments the AI was given, so it cannot point at text that does not exist.
 */
export async function semanticEvidence(repo: Repository, input: { versionId: string; jobId: string }): Promise<EvidenceResult> {
  const version = await repo.getVersion(input.versionId);
  const { job } = await resolveJob(repo, { jobId: input.jobId });
  if (!job) throw badRequest('This job has no description to compare against.');
  const doc = version.document;
  const report = analyzeResume(doc, { job });

  const fragments = resumeFragments(doc)
    .filter((f) => f.kind !== 'header' && f.text.trim().length > 2)
    .slice(0, 40)
    .map((f, i) => ({ id: `f${i + 1}`, label: f.label, text: f.text.slice(0, 300) }));
  const byId = new Map(fragments.map((f) => [f.id, f]));

  const keywords = [...report.keywords]
    .sort((a, b) => IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance] || b.frequency - a.frequency)
    .slice(0, 20);
  if (!keywords.length) return { items: [], aiModel: '', notice: null, disclaimer: EVIDENCE_DISCLAIMER };

  const res = await ai().generate(evidenceMatcherTask, {
    keywords: keywords.map((k) => ({ term: k.term, importance: k.importance })),
    fragments,
    jobRole: job.role || undefined,
  });

  const aiByTerm = new Map(res.output.matches.map((m) => [m.term.trim().toLowerCase(), m]));
  const items = keywords.map((k, i) => {
    // match by term, falling back to position (the prompt asks for the same order)
    const m = aiByTerm.get(k.term.toLowerCase()) ?? (res.output.matches[i]?.term.trim().toLowerCase() === k.term.toLowerCase() ? res.output.matches[i] : undefined);
    const cited = (m?.evidence ?? []).map((id) => byId.get(id.trim())).filter((f): f is NonNullable<typeof f> => Boolean(f));
    // "strong"/"supporting" without a valid citation is not evidence
    const semantic = m && cited.length ? m.status : 'none';
    return {
      term: k.term,
      importance: k.importance,
      deterministic: { matched: k.matched, strength: k.strength },
      semantic,
      note: semantic === 'none' ? (m?.note && !cited.length && m.status !== 'none' ? 'The local AI could not point to a specific part of your resume.' : m?.note ?? '') : m!.note,
      evidence: cited.map((f) => ({ label: f.label, text: f.text })),
    };
  });
  return { items, aiModel: res.model, notice: res.notice, disclaimer: EVIDENCE_DISCLAIMER };
}

/** Numbers the resume itself contains (so the AI can quote them, but not invent new ones). */
function knownNumbers(text: string): Set<string> {
  const out = new Set<string>();
  for (const m of extractMetrics(text)) out.add(m.replace(/[^\d.]/g, ''));
  for (const m of text.match(/\d+(?:\.\d+)?/g) ?? []) out.add(m);
  return out;
}

/** A line is unsafe if it states a number (3+ digits, a percentage or a multiplier) that is not in the resume. */
function introducesNumbers(line: string, known: Set<string>): boolean {
  for (const m of line.matchAll(/(\d+(?:\.\d+)?)\s*(%|x\b|k\b|\+)?/gi)) {
    const n = m[1];
    const significant = Boolean(m[2]) || n.replace('.', '').length >= 3;
    if (significant && !known.has(n)) return true;
  }
  return false;
}

const fmtGain = (i?: SuggestionImpact) => {
  if (!i) return '';
  const parts = [i.overall ? `${i.overall > 0 ? '+' : ''}${i.overall} overall` : '', i.ats ? `${i.ats > 0 ? '+' : ''}${i.ats} ATS` : '', i.match ? `${i.match > 0 ? '+' : ''}${i.match} match` : ''].filter(Boolean);
  return parts.length ? ` (${i.kind === 'potential' ? 'potential ' : ''}${parts.join(', ')})` : '';
};

function impactOf(_doc: ResumeDocument, base: AnalysisReport, job: JobIntelligence | null, next: ResumeDocument): SuggestionImpact {
  return impactBetween(base, analyzeResume(next, { job }), 'measured');
}

/**
 * Review by the AI, grounded in the scoring engine and verified line by line:
 *  - the model gets the engine's findings ranked by measured score gain, and numbered resume lines;
 *  - every proposed rewrite must point at a real line, pass TruthGuard, introduce no new numbers,
 *    and is applied to a copy of the resume and re-scored — rewrites that lower the score are dropped;
 *  - actions are returned biggest measured gain first, ready to apply like any approved change.
 */
export async function resumeReview(repo: Repository, input: { versionId: string; jobId?: string }): Promise<ReviewResult> {
  const version = await repo.getVersion(input.versionId);
  const doc = version.document;
  const { job } = input.jobId ? await resolveJob(repo, { jobId: input.jobId }) : { job: null as JobIntelligence | null };
  const report = measureImpact(doc, analyzeResume(doc, { job }), { job, maxMeasured: 25 });
  const findings = [
    ...report.readiness.blockers.map((b) => `BLOCKER: ${b.title}`),
    ...report.suggestions.filter((s) => s.severity !== 'info').slice(0, 12).map((s) => `${s.title}${fmtGain(s.impact)}`),
  ].slice(0, 14);

  const frags = [...resumeFragments(doc).filter((f) => f.kind === 'summary'), ...bulletFragments(doc)].slice(0, 45);
  const lines = frags.map((f, i) => `F${i + 1} [${f.label}] ${f.text.replace(/\s+/g, ' ').slice(0, 300)}`);

  const res = await ai().generate(resumeReviewTask, {
    facts: resumeFacts(doc),
    findings,
    lines,
    job: job
      ? { role: job.role, company: job.company, critical: job.keywords.filter((k) => k.importance === 'critical').map((k) => k.term), responsibilities: job.responsibilities }
      : null,
  });

  const corpus = resumeToText(doc);
  const known = knownNumbers(corpus);
  let filtered = 0;
  const safe = (xs: string[]) =>
    xs
      .map((x) => x.trim())
      .filter(Boolean)
      .filter((x) => {
        if (introducesNumbers(x, known)) {
          filtered++;
          return false;
        }
        return true;
      });

  const actions: ReviewAction[] = [];
  const seenRefs = new Set<string>();
  for (const a of res.output.actions) {
    const n = Number(a.ref.replace(/\D/g, ''));
    const frag = frags[n - 1];
    if (!frag || seenRefs.has(a.ref) || !a.problem.trim()) { filtered += frag ? 0 : 1; continue; }
    seenRefs.add(a.ref);
    if (introducesNumbers(`${a.problem} ${a.change}`, known)) { filtered++; continue; }
    const action: ReviewAction = { id: hashId('review', frag.label, frag.text), where: frag.label, problem: a.problem.trim(), change: a.change.trim(), original: frag.text };
    const rewrite = a.rewrite.trim();
    if (rewrite && rewrite !== frag.text.trim()) {
      const check = verifyRewrite({ original: frag.text, suggested: rewrite, context: frag.kind === 'summary' ? corpus : itemContext(doc, frag.target.itemId), corpus });
      if (check.status === 'UNSUPPORTED' || introducesNumbers(rewrite, known)) {
        filtered++;
      } else {
        const patch = frag.kind === 'summary'
          ? { op: 'set_summary' as const, target: { section: 'summary' as const }, value: rewrite, expected: frag.text }
          : { op: 'replace_text' as const, target: frag.target, value: rewrite, expected: frag.text };
        const claimClass = check.status === 'SUPPORTED' ? ('derived' as const) : ('needs-verification' as const);
        const applied = applyPatch(doc, patch, undefined, claimClass);
        const impact = applied.applied ? impactOf(doc, report, job, applied.doc) : undefined;
        // a rewrite that makes the resume score worse is not worth offering
        if (impact && impact.overall < 0 && impact.quality <= 0 && impact.ats <= 0) {
          filtered++;
        } else {
          Object.assign(action, { rewrite, truthStatus: check.status, truthReasons: check.reasons, claimClass, patch, impact });
        }
      }
    }
    actions.push(action);
  }
  const gain = (x: ReviewAction) => (x.impact ? x.impact.overall * 3 + x.impact.ats * 2 + (x.impact.match ?? 0) + x.impact.quality * 0.5 : -1);
  actions.sort((a, b) => gain(b) - gain(a));

  // Only requirements from the job that the deterministic engine also found missing.
  const missingSet = new Map(report.keywords.filter((k) => !k.matched).map((k) => [k.term.toLowerCase(), k.term]));
  const missingKeywords = job
    ? [...new Set(res.output.missingKeywords.map((k) => missingSet.get(k.trim().toLowerCase())).filter((k): k is string => Boolean(k)))]
    : [];

  return {
    strengths: safe(res.output.strengths),
    weaknesses: safe(res.output.weaknesses),
    actions,
    suggestions: safe(res.output.suggestions),
    missingKeywords,
    questionsForUser: res.output.questionsForUser.map((q) => q.trim()).filter(Boolean),
    aiModel: res.model,
    notice: res.notice,
    filtered,
    disclaimer: REVIEW_DISCLAIMER,
  };
}
