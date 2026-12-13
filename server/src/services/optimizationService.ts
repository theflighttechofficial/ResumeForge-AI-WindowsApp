import {
  analyzeResume,
  applyPatch,
  applyPatches,
  priorityOf,
  impactBetween,
  findTerms,
  lookupTerm,
  resumeToText,
  stricterTruth,
  verifyRewrite,
  type ClaimClass,
  type JobIntelligence,
  type OptimizationPlan,
  type ResumeDocument,
  type ResumeVersionRecord,
  type Suggestion,
  type SuggestionDecision,
  type SuggestionPatch,
} from '@resumeforge/shared';
import { z } from 'zod';
import { ai } from '../ai/aiService';
import { optimizationTask } from '../ai/tasks';
import { AIError, badRequest, userMessageForAI } from '../lib/errors';
import { logger } from '../lib/logger';
import type { Repository } from '../repositories/types';
import { runAnalysis } from './analysisService';
import { generateSummary, itemContext, skillsAndTech } from './assistService';

/**
 * Rewrites bullet suggestions with the local AI model (small batches).
 * Every rewrite is re-verified by TruthGuard; UNSUPPORTED rewrites lose their patch.
 * Mutates the given suggestions in place.
 */
export async function enhanceBulletsWithAI(document: ResumeDocument, job: JobIntelligence | null, bulletSugs: Suggestion[]): Promise<{ aiUsed: boolean; aiModel?: string; notice?: string }> {
  if (!bulletSugs.length) return { aiUsed: false };
  const corpus = resumeToText(document);
  const jobTerms = new Set(job?.keywords.map((k) => k.term) ?? []);
  const base = analyzeResume(document, { job });
  let model: string | undefined;
  let notice: string | undefined;
  try {
    // small batches keep prompts and outputs comfortable for local models
    const all = bulletSugs.slice(0, 15);
    for (let start = 0; start < all.length; start += 5) {
      const chunk = all.slice(start, start + 5);
      const batch = chunk.map((s, i) => {
        const context = itemContext(document, s.target!.itemId);
        // job keywords the same role/project already shows, but this bullet does not name
        const inBullet = new Set(findTerms(s.original!).keys());
        const jobTermsInContext = job ? [...findTerms(context).keys()].filter((t) => jobTerms.has(t) && !inBullet.has(t)).slice(0, 6) : [];
        return { ref: `b${i + 1}`, text: s.original!, context: context.slice(0, 1200), issues: [s.what], jobTermsInContext };
      });
      const res = await ai().generate(optimizationTask, {
        bullets: batch,
        resumeSkills: skillsAndTech(document),
        jobRole: job?.role,
        jobKeywords: job?.keywords.map((k) => k.term),
      });
      model = res.model;
      notice = res.notice ?? notice;
      for (const rw of res.output.rewrites) {
        const idx = Number(rw.ref.replace(/\D/g, '')) - 1;
        const sug = chunk[idx];
        if (!sug || !rw.text.trim() || rw.text.trim() === sug.original) continue;
        const check = verifyRewrite({ original: sug.original!, suggested: rw.text, context: itemContext(document, sug.target!.itemId), corpus });
        const status = stricterTruth(rw.selfAssessment, check.status);
        sug.source = 'ai';
        sug.suggested = rw.text.trim();
        sug.truthStatus = status;
        sug.truthReasons = check.reasons;
        sug.claimClass = status === 'SUPPORTED' ? 'derived' : status === 'INFERRED' ? 'needs-verification' : 'unsupported';
        if (rw.rationale) sug.how = `${rw.rationale}${rw.needsMetric ? ' Consider adding a measurable result here if you have one.' : ''}`;
        sug.patch = status === 'UNSUPPORTED' ? undefined : { op: 'replace_text', target: sug.target!, value: rw.text.trim(), expected: sug.original };
        // measure the rewrite: keep it only if it does not make the resume score worse
        if (sug.patch) {
          const applied = applyPatch(document, sug.patch, undefined, sug.claimClass);
          if (applied.applied) {
            const a = analyzeResume(applied.doc, { job });
            sug.impact = impactBetween(base, a, 'measured');
            if (sug.impact.overall < 0 && sug.impact.quality <= 0) {
              sug.patch = undefined;
              sug.truthReasons = [...(sug.truthReasons ?? []), 'This rewrite would lower your score, so it is shown for reference only.'];
            }
          }
        }
      }
    }
    return { aiUsed: true, aiModel: model, notice };
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    logger.warn('optimization AI failed', { kind: err.kind });
    return { aiUsed: Boolean(model), aiModel: model, notice: `${userMessageForAI(err.kind)} Showing rule-based optimizations ${model ? 'for the remaining bullets' : 'only'}.` };
  }
}

const OPTIMIZABLE = new Set(['bullet', 'impact', 'quantification', 'summary', 'skills', 'redundancy', 'keyword']);

export async function buildOptimizationPlan(repo: Repository, input: { versionId: string; jobId?: string; useAI: boolean }): Promise<OptimizationPlan> {
  const { record, report, document } = await runAnalysis(repo, { versionId: input.versionId, jobId: input.jobId, persist: true });
  const corpus = resumeToText(document);
  const useAI = input.useAI;
  let notice: string | undefined;
  let aiUsed = false;
  let aiModel: string | null = null;

  const opportunities: Suggestion[] = report.suggestions.filter((s) => OPTIMIZABLE.has(s.type)).map((s) => ({ ...s }));

  // ---- AI bullet rewrites (one batched call) ------------------------------------
  const bulletSugs = opportunities.filter((s) => (s.type === 'bullet' || s.type === 'impact' || s.type === 'quantification') && s.target?.index !== undefined && s.original);
  if (useAI && bulletSugs.length) {
    const r = await enhanceBulletsWithAI(document, report.job, bulletSugs);
    aiUsed = r.aiUsed;
    aiModel = r.aiModel ?? null;
    notice = r.notice;
  }

  // ---- Summary variants --------------------------------------------------------------
  const summarySug = opportunities.find((s) => s.type === 'summary');
  if (summarySug) {
    try {
      const variants = await generateSummary(document, report.job);
      aiUsed = aiUsed || variants.aiUsed;
      const usable = variants.variants.filter((v) => v.truthStatus !== 'UNSUPPORTED');
      summarySug.alternatives = variants.variants;
      const best = usable.find((v) => v.label === 'Job-targeted') ?? usable.find((v) => v.label === 'Technical') ?? usable[0];
      if (best) {
        summarySug.suggested = best.text;
        summarySug.truthStatus = best.truthStatus;
        summarySug.truthReasons = best.truthReasons;
        summarySug.source = variants.aiUsed ? 'ai' : 'rules';
        summarySug.claimClass = best.truthStatus === 'SUPPORTED' ? 'derived' : 'needs-verification';
        summarySug.patch = { op: 'set_summary', target: { section: 'summary' }, value: best.text, expected: document.summary };
      }
    } catch (err) {
      if (!(err instanceof AIError)) throw err;
    }
  }

  // the AI-written summary is measured like everything else, then all opportunities are ranked by value
  if (summarySug?.patch) {
    const applied = applyPatch(document, summarySug.patch, undefined, summarySug.claimClass);
    if (applied.applied) {
      const a = analyzeResume(applied.doc, { job: report.job });
      summarySug.impact = impactBetween(report, a, 'measured');
    }
  }
  for (const o of opportunities) o.priority = priorityOf(o);
  opportunities.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));

  const byType: Record<string, number> = {};
  for (const o of opportunities) byType[o.type] = (byType[o.type] ?? 0) + 1;
  const autoApplicable = opportunities.filter((o) => o.patch && o.truthStatus === 'SUPPORTED').length;
  const needsReview = opportunities.filter((o) => o.patch && o.truthStatus === 'INFERRED').length;
  const blocked = opportunities.filter((o) => o.truthStatus === 'UNSUPPORTED').length;

  return {
    analysisId: record?.id ?? null,
    versionId: input.versionId,
    jobId: record?.jobId ?? null,
    aiUsed,
    aiProvider: aiUsed ? aiModel : null,
    notice,
    opportunities,
    counts: { total: opportunities.length, autoApplicable, needsReview, blocked, byType },
  };
}

// ---------------------------------------------------------------------------

const PatchSchema = z.object({
  op: z.enum(['replace_text', 'set_summary', 'add_skills', 'remove_skills']),
  target: z.object({ section: z.string(), itemId: z.string().optional(), field: z.string().optional(), index: z.number().int().optional() }),
  value: z.union([z.string().max(2000), z.array(z.string().max(80)).max(50)]),
  expected: z.string().max(2000).optional(),
  bucket: z.enum(['technical', 'tools', 'softSkills']).optional(),
});
const ClientSuggestion = z.object({
  id: z.string().max(64),
  truthStatus: z.enum(['SUPPORTED', 'INFERRED', 'UNSUPPORTED']).optional(),
  claimClass: z.enum(['verified', 'user-provided', 'derived', 'needs-verification', 'unsupported']).optional(),
  patch: PatchSchema.optional(),
});

export interface ApplyResult {
  version: ResumeVersionRecord;
  results: Array<{ id: string; applied: boolean; reason?: string }>;
  newScore: number | null;
  previousScore: number | null;
}

export async function applyOptimization(
  repo: Repository,
  input: { versionId: string; analysisId?: string | null; decisions: SuggestionDecision[]; suggestions: unknown[]; saveAs?: { name: string } },
): Promise<ApplyResult> {
  const version = await repo.getVersion(input.versionId);
  const corpus = resumeToText(version.document);
  const sugs = new Map<string, z.infer<typeof ClientSuggestion>>();
  for (const raw of input.suggestions) {
    const r = ClientSuggestion.safeParse(raw);
    if (r.success) sugs.set(r.data.id, r.data);
  }

  const patches: Array<{ id: string; patch: SuggestionPatch; override?: string; claim?: ClaimClass }> = [];
  const results: ApplyResult['results'] = [];
  for (const d of input.decisions) {
    if (d.action === 'reject') continue;
    const s = sugs.get(d.suggestionId);
    if (!s?.patch) { results.push({ id: d.suggestionId, applied: false, reason: 'This suggestion has no automatic change.' }); continue; }
    const patch = s.patch as SuggestionPatch;
    if (d.action === 'accept') {
      if (s.truthStatus === 'UNSUPPORTED') { results.push({ id: d.suggestionId, applied: false, reason: 'Unsupported content is never applied.' }); continue; }
      // Re-verify server-side: never trust the client's truth label.
      if (patch.op === 'replace_text' || patch.op === 'set_summary') {
        const check = verifyRewrite({ original: patch.expected ?? '', suggested: String(patch.value), context: corpus, corpus });
        if (check.status === 'UNSUPPORTED') { results.push({ id: d.suggestionId, applied: false, reason: check.reasons[0] }); continue; }
      }
      if (patch.op === 'add_skills') {
        const vals = Array.isArray(patch.value) ? patch.value : [patch.value];
        const evidenced = findTerms(corpus);
        const unknown = vals.filter((v) => !corpus.toLowerCase().includes(v.toLowerCase()) && !evidenced.has(lookupTerm(v)?.canonical ?? '\u0000'));
        if (unknown.length) { results.push({ id: d.suggestionId, applied: false, reason: `Not evidenced in your resume: ${unknown.join(', ')}` }); continue; }
      }
      // Explicitly accepting an INFERRED change is the user confirming it is accurate.
      const claim: ClaimClass = s.truthStatus === 'INFERRED' ? 'user-provided' : s.claimClass === 'verified' ? 'verified' : 'derived';
      patches.push({ id: d.suggestionId, patch, claim });
    } else if (d.action === 'edit') {
      if (!d.editedText?.trim()) { results.push({ id: d.suggestionId, applied: false, reason: 'Edited text was empty.' }); continue; }
      if (patch.op !== 'replace_text' && patch.op !== 'set_summary') { results.push({ id: d.suggestionId, applied: false, reason: 'This change cannot be edited.' }); continue; }
      patches.push({ id: d.suggestionId, patch, override: d.editedText.trim() });
    }
  }

  const applied = applyPatches(version.document, patches);
  results.push(...applied.results);
  const anyApplied = applied.results.some((r) => r.applied);
  if (!anyApplied && !input.saveAs) {
    if (input.decisions.every((d) => d.action === 'reject') && input.analysisId) {
      await repo.updateSuggestionStatuses(input.analysisId, input.decisions.map((d) => ({ key: d.suggestionId, status: 'rejected' as const })));
    }
    if (!input.decisions.some((d) => d.action !== 'reject')) return { version, results, newScore: version.latestScore, previousScore: version.latestScore };
    if (!results.length) throw badRequest('Nothing to apply.');
  }

  // The master resume is never overwritten: changes to it always go to a new version.
  const saveAs = input.saveAs ?? (version.isMaster ? { name: `${version.name} (optimized)`.slice(0, 120) } : undefined);
  let target: ResumeVersionRecord;
  if (saveAs) {
    const dup = await repo.duplicateVersion(input.versionId, saveAs.name, { jobId: version.jobId, source: 'optimizer' });
    target = await repo.updateVersion(dup.id, { document: applied.doc });
  } else {
    target = await repo.updateVersion(input.versionId, { document: applied.doc, snapshotReason: 'Before optimization' });
  }

  if (input.analysisId) {
    const appliedIds = new Set(applied.results.filter((r) => r.applied).map((r) => r.id));
    const statuses = input.decisions
      .map((d) => ({ key: d.suggestionId, status: d.action === 'reject' ? ('rejected' as const) : appliedIds.has(d.suggestionId) ? (d.action === 'edit' ? ('edited' as const) : ('accepted' as const)) : null }))
      .filter((x): x is { key: string; status: 'rejected' | 'edited' | 'accepted' } => x.status !== null);
    if (statuses.length) await repo.updateSuggestionStatuses(input.analysisId, statuses);
  }

  const previousScore = version.latestScore;
  const jobId = (input.analysisId ? (await repo.getAnalysis(input.analysisId)).jobId : null) ?? version.jobId ?? undefined;
  const after = await runAnalysis(repo, { versionId: target.id, jobId: jobId ?? undefined, persist: true });
  return { version: await repo.getVersion(target.id), results, newScore: after.report.scores.ats, previousScore };
}
