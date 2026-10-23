import {
  analyzeJobDescription,
  analyzeProjects,
  analyzeResume,
  measureImpact,
  applyPatch,
  AUTO_APPLICABLE_CLASSES,
  bulletQuestions,
  careerIntelligence,
  composeWithFacts,
  findTerms,
  lookupTerm,
  provenanceKey,
  resumeFragments,
  resumeToText,
  SUPPORTING_TERMS,
  verifyRewrite,
  type AnalysisRecord,
  type AnalysisReport,
  type ApplyChangesRequest,
  type AutoOptimizeRequest,
  type AutoOptimizeResult,
  type CategoryDelta,
  type ClaimClass,
  type ExportValidationResult,
  type JobIntelligence,
  type OptimizationChange,
  type OptimizationPass,
  type ReadinessRequest,
  type ReadinessResult,
  type ResumeDocument,
  type ResumeVersionRecord,
  type SmartQuestion,
  type Suggestion,
  type SuggestionPatch,
  type SuggestionTarget,
  type WithFactsRequest,
  type WithFactsResult,
} from '@resumeforge/shared';
import type { z } from 'zod';
import { badRequest, conflict } from '../lib/errors';
import { logger } from '../lib/logger';
import type { Repository } from '../repositories/types';
import { resolveJob } from './analysisService';
import { generateSummary, itemContext } from './assistService';
import { renderResumePdf } from './export/pdf';
import { validateGeneratedPdf } from './export/validate';
import { enhanceBulletsWithAI } from './optimizationService';

/*
 * ATS Readiness service
 * ---------------------------------------------------------------------------
 * The SCORING engine (shared/engine/readiness.ts) and this OPTIMIZER are separate:
 * the optimizer only proposes changes; every pass is re-scored by the unchanged,
 * frozen benchmark — and measured on the real exported PDF.
 */

type ReadinessBody = z.infer<typeof ReadinessRequest>;
type AutoBody = z.infer<typeof AutoOptimizeRequest>;
type FactsBody = z.infer<typeof WithFactsRequest>;

export const MAX_OPTIMIZATION_PASSES = 3;

/** Suggestion types the optimizer may apply automatically (when truthful). */
const AUTO_TYPES = new Set(['bullet', 'impact', 'quantification', 'summary', 'skills', 'redundancy', 'keyword']);

interface Target {
  job: JobIntelligence;
  jobId: string | null;
  jobContext: { company: string; role: string };
}

interface Evaluation {
  report: AnalysisReport;
  validation: ExportValidationResult;
}

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

export async function resolveStudentMode(repo: Repository, override?: 'auto' | 'on' | 'off'): Promise<boolean | undefined> {
  const pref = override ?? (await repo.getProfile()).preferences.studentMode ?? 'auto';
  return pref === 'on' ? true : pref === 'off' ? false : undefined;
}

/** Resolves the job to measure against; a pasted description is saved to the job workspace (unless saveJob=false). */
async function resolveTarget(repo: Repository, input: ReadinessBody | AutoBody): Promise<Target> {
  if (input.jobId) {
    const { job, jobId } = await resolveJob(repo, { jobId: input.jobId });
    if (!job) throw badRequest('This saved job has no description to analyse.');
    return { job, jobId, jobContext: { company: input.company || job.company, role: input.role || job.role } };
  }
  const text = (input.description ?? '').trim();
  if (text.length < 40) throw badRequest('Paste the full job description (at least a few lines).');
  const job = analyzeJobDescription({ text, company: input.company, role: input.role });
  let jobId: string | null = null;
  if (input.saveJob) {
    const saved = await repo.createJob({
      company: input.company || job.company || '',
      role: input.role || job.role || '',
      description: text,
      url: input.url ?? '',
      location: input.location ?? '',
      status: 'saved',
      notes: '',
      intelligence: job,
    });
    jobId = saved.id;
  }
  return { job, jobId, jobContext: { company: input.company || job.company, role: input.role || job.role } };
}

/** Score a document against the frozen benchmark, measuring parsing on the actual exported PDF. */
async function evaluate(doc: ResumeDocument, t: Target, studentMode: boolean | undefined): Promise<Evaluation> {
  const pdf = await renderResumePdf(doc);
  const validation = await validateGeneratedPdf(pdf, doc);
  const report = analyzeResume(doc, { job: t.job, exportValidation: validation, studentMode, jobContext: t.jobContext });
  return { report, validation };
}

function smartQuestions(doc: ResumeDocument, report: AnalysisReport) {
  const projects = analyzeProjects(doc);
  const seen = new Set<string>();
  const questions: SmartQuestion[] = [];
  for (const q of [...projects.flatMap((p) => p.questions), ...bulletQuestions(report.bullets, 10)]) {
    const k = provenanceKey(q.target);
    if (seen.has(k)) continue;
    seen.add(k);
    questions.push(q);
  }
  return { projects, questions: questions.slice(0, 10) };
}

async function persist(repo: Repository, versionId: string, jobId: string | null, report: AnalysisReport, opts: { linkJob?: boolean } = {}): Promise<AnalysisRecord> {
  const record = await repo.createAnalysis({ versionId, jobId, report, aiProvider: null });
  await repo.setVersionScore(versionId, report.scores.ats);
  if (jobId) {
    const saved = await repo.getJob(jobId);
    if (opts.linkJob || !saved.resumeVersionId || saved.resumeVersionId === versionId) await repo.updateJob(jobId, { atsScore: report.scores.ats, resumeVersionId: versionId });
  }
  return record;
}

const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase();

function patchKey(p: SuggestionPatch): string {
  if (p.op === 'set_summary') return provenanceKey({ section: 'summary' });
  if (p.op === 'add_skills' || p.op === 'remove_skills') return `skills:${[p.value].flat().map((v) => norm(String(v))).sort().join(',')}`;
  return provenanceKey(p.target);
}

/** Server-side re-verification — the optimizer never trusts a label it did not compute itself. */
function verifiedForAuto(doc: ResumeDocument, s: Suggestion): boolean {
  const p = s.patch;
  if (!p) return false;
  if (s.truthStatus !== 'SUPPORTED') return false;
  if (!s.claimClass || !AUTO_APPLICABLE_CLASSES.includes(s.claimClass)) return false;
  const corpus = resumeToText(doc);
  if (p.op === 'replace_text' || p.op === 'set_summary') {
    const context = p.op === 'replace_text' ? `${itemContext(doc, p.target.itemId)}\n${corpus}` : corpus;
    return verifyRewrite({ original: p.expected ?? '', suggested: String(p.value), context, corpus }).status === 'SUPPORTED';
  }
  if (p.op === 'add_skills') {
    const evidenced = findTerms(corpus);
    const vals = [p.value].flat().map(String);
    return vals.every((v) => corpus.toLowerCase().includes(v.toLowerCase()) || evidenced.has(lookupTerm(v)?.canonical ?? '\u0000'));
  }
  return p.op === 'remove_skills';
}

function jobRelevantTerms(job: JobIntelligence): Set<string> {
  const out = new Set<string>();
  for (const k of job.keywords) {
    out.add(k.term.toLowerCase());
    for (const t of SUPPORTING_TERMS[k.term] ?? []) out.add(t.toLowerCase());
  }
  return out;
}

function contextLabel(doc: ResumeDocument, t: SuggestionTarget | undefined, fallback: string): string {
  if (!t) return fallback;
  if (t.section === 'summary') return 'Summary';
  if (t.section === 'skills') return 'Skills';
  const f = resumeFragments(doc).find((x) => x.target.section === t.section && x.target.itemId === t.itemId && x.target.index === t.index);
  return f?.label ?? fallback;
}

function describeChange(doc: ResumeDocument, s: Suggestion, pass: number): OptimizationChange {
  const p = s.patch!;
  const isSkills = p.op === 'add_skills' || p.op === 'remove_skills';
  const vals = [p.value].flat().map(String);
  return {
    id: s.id,
    pass,
    title: s.title,
    context: contextLabel(doc, p.target, s.section),
    before: isSkills ? (p.op === 'remove_skills' ? vals.join(', ') : '') : (p.expected ?? s.original ?? ''),
    after: isSkills ? (p.op === 'add_skills' ? `Added to Skills: ${vals.join(', ')}` : 'Removed duplicate entries') : String(p.value),
    claimClass: s.claimClass as ClaimClass,
    source: s.source === 'ai' ? 'ai' : 'rules',
    patch: p,
  };
}

const headline = (r: AnalysisReport) => ({
  readiness: r.readiness.score,
  jobMatch: r.scores.jobMatch,
  quality: r.scores.contentQuality,
  status: r.readiness.status,
  statusLabel: r.readiness.statusLabel,
});

function tailoredName(t: Target): string {
  const label = [t.jobContext.company, t.jobContext.role].filter(Boolean).join(' — ');
  return (label || 'Tailored resume').slice(0, 120);
}

// ---------------------------------------------------------------------------
// 1. Readiness check
// ---------------------------------------------------------------------------

export async function runReadiness(repo: Repository, input: ReadinessBody): Promise<ReadinessResult> {
  const version = await repo.getVersion(input.versionId);
  const target = await resolveTarget(repo, input);
  const studentMode = await resolveStudentMode(repo, input.studentMode);
  const evaluated = await evaluate(version.document, target, studentMode);
  const validation = evaluated.validation;
  // measured effect of each recommendation (same benchmark, same export validation), best first
  const report = measureImpact(version.document, evaluated.report, { job: target.job, exportValidation: validation, studentMode, jobContext: target.jobContext });
  const analysis = await persist(repo, version.id, target.jobId, report);
  return { analysis, report, readiness: report.readiness, exportValidation: validation, jobId: target.jobId, ...smartQuestions(version.document, report) };
}

// ---------------------------------------------------------------------------
// 2. Automatic optimization loop (max 3 passes)
// ---------------------------------------------------------------------------

export async function autoOptimize(repo: Repository, input: AutoBody): Promise<AutoOptimizeResult> {
  const source = await repo.getVersion(input.versionId);
  const target = await resolveTarget(repo, input);
  const studentMode = await resolveStudentMode(repo, input.studentMode);
  const maxPasses = Math.min(input.maxPasses ?? MAX_OPTIMIZATION_PASSES, MAX_OPTIMIZATION_PASSES);

  let doc = source.document;
  let current = await evaluate(doc, target, studentMode);
  const first = current;
  const passes: OptimizationPass[] = [];
  const changes: OptimizationChange[] = [];
  const touched = new Set<string>();
  let aiUsed = false;
  let notice: string | undefined;
  let stoppedBecause: AutoOptimizeResult['stoppedBecause'] = 'max-passes';

  const fastAnalyze = (d: ResumeDocument) => analyzeResume(d, { job: target.job, exportValidation: current.validation, studentMode, jobContext: target.jobContext });

  for (let pass = 1; pass <= maxPasses; pass++) {
    if (current.report.readiness.ready) { stoppedBecause = 'ready'; break; }

    const candidates = current.report.suggestions
      .filter((s) => AUTO_TYPES.has(s.type) && !(s.patch && touched.has(patchKey(s.patch))))
      .map((s) => ({ ...s }));

    // First pass: let the AI provider (if configured) propose stronger bullet rewrites.
    if (pass === 1 && input.useAI) {
      const bullets = candidates.filter((s) => (s.type === 'bullet' || s.type === 'impact' || s.type === 'quantification') && s.target?.index !== undefined && s.original);
      const r = await enhanceBulletsWithAI(doc, target.job, bullets);
      aiUsed = aiUsed || r.aiUsed;
      notice = notice ?? r.notice;
    }
    // A summary composed only from resume facts.
    const summarySug = candidates.find((s) => s.type === 'summary' && !touched.has(provenanceKey({ section: 'summary' })));
    if (summarySug) {
      try {
        const v = await generateSummary(doc, target.job);
        aiUsed = aiUsed || v.aiUsed;
        const best = v.variants.filter((x) => x.truthStatus === 'SUPPORTED').sort((a, b) => (a.label === 'Job-targeted' ? -1 : 0) - (b.label === 'Job-targeted' ? -1 : 0))[0];
        if (best) {
          summarySug.suggested = best.text;
          summarySug.truthStatus = 'SUPPORTED';
          summarySug.claimClass = 'derived';
          summarySug.source = v.aiUsed ? 'ai' : 'rules';
          summarySug.patch = { op: 'set_summary', target: { section: 'summary' }, value: best.text, expected: doc.summary };
        }
      } catch (err) {
        logger.warn('summary generation failed during auto-optimize', { err: String(err) });
      }
    }

    // Skills are only auto-added when relevant to THIS job (evidenced, never invented);
    // other "used but not listed" skills stay as manual suggestions.
    const relevant = jobRelevantTerms(target.job);
    for (const s of candidates) {
      if (s.patch?.op !== 'add_skills') continue;
      const keep = [s.patch.value].flat().map(String).filter((v) => relevant.has((lookupTerm(v)?.canonical ?? v).toLowerCase()));
      s.patch = keep.length ? { ...s.patch, value: keep } : undefined;
    }
    const safe = candidates.filter((s) => verifiedForAuto(doc, s));
    if (!safe.length) { stoppedBecause = 'no-safe-changes'; break; }

    // Greedy, one change at a time: keep a change only if the benchmark does not go down.
    let working = doc;
    let workingReport = current.report;
    const accepted: Suggestion[] = [];
    let rejected = 0;
    const order: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
    for (const s of safe.sort((a, b) => (order[a.severity] ?? 9) - (order[b.severity] ?? 9))) {
      const r = applyPatch(working, s.patch!, undefined, s.claimClass);
      if (!r.applied) { rejected++; continue; }
      const a = fastAnalyze(r.doc);
      if (a.readiness.score < workingReport.readiness.score || a.scores.contentQuality < workingReport.scores.contentQuality) { rejected++; continue; }
      working = r.doc;
      workingReport = a;
      accepted.push(s);
    }
    if (!accepted.length) {
      passes.push({ pass, scoreBefore: current.report.readiness.score, scoreAfter: current.report.readiness.score, applied: 0, rejected, reverted: false, note: 'No remaining automatic change improved the benchmark.' });
      stoppedBecause = 'no-improvement';
      break;
    }

    // Re-score the whole pass on a freshly exported PDF.
    const next = await evaluate(working, target, studentMode);
    if (next.report.readiness.score < current.report.readiness.score || next.report.scores.contentQuality < current.report.scores.contentQuality) {
      passes.push({ pass, scoreBefore: current.report.readiness.score, scoreAfter: next.report.readiness.score, applied: 0, rejected: rejected + accepted.length, reverted: true, note: 'The exported PDF scored lower, so this pass was reverted.' });
      stoppedBecause = 'no-improvement';
      break;
    }
    for (const s of accepted) {
      touched.add(patchKey(s.patch!));
      changes.push(describeChange(doc, s, pass));
    }
    passes.push({ pass, scoreBefore: current.report.readiness.score, scoreAfter: next.report.readiness.score, applied: accepted.length, rejected, reverted: false, note: `${accepted.length} verified change${accepted.length === 1 ? '' : 's'} applied.` });
    doc = working;
    current = next;
  }
  if (current.report.readiness.ready) stoppedBecause = 'ready';
  // Whatever is left cannot be fixed automatically without inventing facts.
  const remaining = current.report.readiness.blockers.map((b) =>
    b.fix === 'auto' && stoppedBecause !== 'max-passes'
      ? { ...b, fix: 'user-input' as const, detail: `${b.detail} No further automatic change is possible without your input — answer the questions below or edit these lines yourself.` }
      : b,
  );

  const deltasOf = (from: AnalysisReport, to: AnalysisReport): CategoryDelta[] =>
    to.readiness.categories.map((c) => {
      const b = from.readiness.categories.find((x) => x.key === c.key)!;
      return { key: c.key as CategoryDelta['key'], label: c.label, max: c.max, before: b.score, after: c.score, delta: Math.round((c.score - b.score) * 10) / 10 };
    });

  if (input.preview) {
    // Nothing is saved: the user reviews every proposed change and approves the ones to apply.
    return {
      version: source, sourceVersionId: source.id, createdTailored: false, jobId: target.jobId, analysisId: null, aiUsed, notice, stoppedBecause, preview: true,
      before: headline(first.report), after: headline(current.report), deltas: deltasOf(first.report, current.report), passes, changes,
      readiness: current.report.readiness, report: current.report, exportValidation: current.validation, remaining, ...smartQuestions(doc, current.report),
    };
  }

  // Never destroy the master: optimized content goes to a tailored copy.
  let version: ResumeVersionRecord = source;
  let createdTailored = false;
  if (changes.length) {
    if (source.isMaster) {
      const dup = await repo.duplicateVersion(source.id, tailoredName(target), { jobId: target.jobId, source: 'optimizer' });
      version = await repo.updateVersion(dup.id, { document: doc });
      createdTailored = true;
    } else {
      version = await repo.updateVersion(source.id, { document: doc, snapshotReason: 'Before auto-optimization', ...(target.jobId && !source.jobId ? { jobId: target.jobId } : {}) });
    }
  }
  const analysis = await persist(repo, version.id, target.jobId, current.report, { linkJob: createdTailored });
  version = await repo.getVersion(version.id);

  const deltas: CategoryDelta[] = current.report.readiness.categories.map((c) => {
    const b = first.report.readiness.categories.find((x) => x.key === c.key)!;
    return { key: c.key as CategoryDelta['key'], label: c.label, max: c.max, before: b.score, after: c.score, delta: Math.round((c.score - b.score) * 10) / 10 };
  });

  return {
    version,
    sourceVersionId: source.id,
    createdTailored,
    jobId: target.jobId,
    analysisId: analysis.id,
    aiUsed,
    notice,
    stoppedBecause,
    preview: false,
    before: headline(first.report),
    after: headline(current.report),
    deltas,
    passes,
    changes,
    readiness: current.report.readiness,
    report: current.report,
    exportValidation: current.validation,
    remaining,
    ...smartQuestions(doc, current.report),
  };
}

// ---------------------------------------------------------------------------
// 3. Smart questions → bullet rebuilt from the user's own facts
// ---------------------------------------------------------------------------

export async function improveWithFacts(repo: Repository, input: FactsBody): Promise<WithFactsResult> {
  const version = await repo.getVersion(input.versionId);
  const doc = version.document;
  const t = input.target;
  const item = (doc[t.section] as Array<{ id: string; bullets: string[] }>).find((x) => x.id === t.itemId);
  const current = item?.bullets[t.index];
  if (current === undefined) throw badRequest('That bullet no longer exists.');
  if (norm(current) !== norm(input.original)) throw conflict('This bullet changed since the question was asked. Re-run the check and try again.');

  const { text, added } = composeWithFacts(input.original, input.facts);
  if (!added) throw badRequest('Enter at least one fact, or choose Skip.');
  const check = verifyRewrite({ original: input.original, suggested: text, context: `${itemContext(doc, t.itemId)}\n${added}`, corpus: resumeToText(doc) });
  const claimClass: ClaimClass = check.status === 'UNSUPPORTED' ? 'unsupported' : 'user-provided';
  const target: SuggestionTarget = { section: t.section, itemId: t.itemId, field: 'bullets', index: t.index };

  let applied = false;
  let updated: ResumeVersionRecord | undefined;
  if (input.apply && claimClass === 'user-provided') {
    const r = applyPatch(doc, { op: 'replace_text', target, expected: input.original, value: text }, undefined, 'user-provided');
    if (!r.applied) throw conflict(r.reason ?? 'Could not apply the change.');
    updated = await repo.updateVersion(version.id, { document: r.doc, snapshotReason: 'Added your measurable results' });
    applied = true;
  }
  return { original: input.original, text, added, truthStatus: check.status, truthReasons: check.reasons, claimClass, applied, version: updated, target };
}

/** The user confirms that flagged statements are accurate (Resume Truth System). */
export async function confirmClaims(repo: Repository, versionId: string, keys: string[]): Promise<ResumeVersionRecord> {
  const version = await repo.getVersion(versionId);
  const provenance = { ...(version.document.provenance ?? {}) };
  let changed = 0;
  for (const k of keys) {
    if (provenance[k] === 'needs-verification' || provenance[k] === 'unsupported') { provenance[k] = 'user-provided'; changed++; }
  }
  if (!changed) return version;
  return repo.updateVersion(versionId, { document: { ...version.document, provenance }, snapshotReason: 'Confirmed flagged statements' });
}

// ---------------------------------------------------------------------------
// 4. Career intelligence across saved jobs
// ---------------------------------------------------------------------------

export async function careerOverview(repo: Repository, versionId?: string) {
  const jobs = await repo.listJobs();
  const intel: JobIntelligence[] = [];
  for (const j of jobs) {
    if (j.intelligence) intel.push(j.intelligence);
    else if (j.description.trim().length >= 40) intel.push(analyzeJobDescription({ text: j.description, company: j.company, role: j.role }));
  }
  let version: ResumeVersionRecord | null = null;
  if (versionId) version = await repo.getVersion(versionId);
  else {
    const master = (await repo.listVersions()).filter((v) => v.isMaster).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    if (master) version = await repo.getVersion(master.id);
  }
  return {
    versionId: version?.id ?? null,
    versionName: version?.name ?? null,
    intelligence: careerIntelligence(version?.document ?? null, intel),
  };
}

// ---------------------------------------------------------------------------
// 2b. Apply the changes the user approved from a preview
// ---------------------------------------------------------------------------

type ApplyBody = z.infer<typeof ApplyChangesRequest>;

export async function applyApprovedChanges(repo: Repository, input: ApplyBody): Promise<AutoOptimizeResult> {
  const source = await repo.getVersion(input.versionId);
  const target = await resolveTarget(repo, { versionId: input.versionId, jobId: input.jobId, saveJob: false, studentMode: input.studentMode });
  const studentMode = await resolveStudentMode(repo, input.studentMode);
  const first = await evaluate(source.document, target, studentMode);

  let doc = source.document;
  const applied: OptimizationChange[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  for (const c of input.changes) {
    // The server re-verifies every approved change against the CURRENT resume — a client can't smuggle facts in.
    if (!AUTO_APPLICABLE_CLASSES.includes(c.claimClass)) { skipped.push({ id: c.id, reason: 'Only verified, user-provided or derived changes can be applied.' }); continue; }
    const fake = { id: c.id, type: 'bullet', severity: 'medium', section: c.patch.target.section, title: c.title, what: '', why: '', how: '', confidence: 1, source: c.source, truthStatus: 'SUPPORTED', claimClass: c.claimClass, patch: c.patch } as unknown as Suggestion;
    if (!verifiedForAuto(doc, fake)) { skipped.push({ id: c.id, reason: 'This change could not be verified against your resume.' }); continue; }
    const r = applyPatch(doc, c.patch as SuggestionPatch, undefined, c.claimClass);
    if (!r.applied) { skipped.push({ id: c.id, reason: r.reason ?? 'The resume changed since this suggestion was made.' }); continue; }
    applied.push(describeChange(doc, fake, c.pass));
    doc = r.doc;
  }

  let version: ResumeVersionRecord = source;
  let createdTailored = false;
  if (applied.length) {
    if (source.isMaster) {
      const dup = await repo.duplicateVersion(source.id, tailoredName(target), { jobId: target.jobId, source: 'optimizer' });
      version = await repo.updateVersion(dup.id, { document: doc });
      createdTailored = true;
    } else {
      version = await repo.updateVersion(source.id, { document: doc, snapshotReason: 'Before applying optimization', ...(target.jobId && !source.jobId ? { jobId: target.jobId } : {}) });
    }
  }
  const after = await evaluate(doc, target, studentMode);
  const analysis = await persist(repo, version.id, target.jobId, after.report, { linkJob: createdTailored });
  version = await repo.getVersion(version.id);
  const deltas: CategoryDelta[] = after.report.readiness.categories.map((c) => {
    const b = first.report.readiness.categories.find((x) => x.key === c.key)!;
    return { key: c.key as CategoryDelta['key'], label: c.label, max: c.max, before: b.score, after: c.score, delta: Math.round((c.score - b.score) * 10) / 10 };
  });
  return {
    version, sourceVersionId: source.id, createdTailored, jobId: target.jobId, analysisId: analysis.id, aiUsed: applied.some((c) => c.source === 'ai'), notice: undefined,
    stoppedBecause: after.report.readiness.ready ? 'ready' : 'applied', preview: false, skipped,
    before: headline(first.report), after: headline(after.report), deltas,
    passes: [{ pass: 1, scoreBefore: first.report.readiness.score, scoreAfter: after.report.readiness.score, applied: applied.length, rejected: skipped.length, reverted: false, note: `${applied.length} approved change${applied.length === 1 ? '' : 's'} applied.` }],
    changes: applied, readiness: after.report.readiness, report: after.report, exportValidation: after.validation, remaining: after.report.readiness.blockers, ...smartQuestions(doc, after.report),
  };
}
