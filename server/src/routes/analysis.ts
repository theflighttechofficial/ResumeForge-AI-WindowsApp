import { Router } from 'express';
import { z } from 'zod';
import {
  AnalyzeJobRequest,
  AnalyzeResumeRequest,
  ApplyOptimizationRequest,
  EvidenceRequest,
  GenerateSummaryRequest,
  ImproveBulletRequest,
  MatchRequest,
  OptimizeRequest,
  ReviewRequest,
} from '@resumeforge/shared';
import { ctx, pid, validateBody } from '../middleware';
import { resolveJob, runAnalysis } from '../services/analysisService';
import { generateSummary, improveBullet } from '../services/assistService';
import { analyzeJob } from '../services/jobService';
import { applyOptimization, buildOptimizationPlan } from '../services/optimizationService';
import { resumeReview, semanticEvidence } from '../services/semanticService';

export const analysisRouter = Router();

// ---- deterministic analysis ---------------------------------------------------
analysisRouter.post('/analyze/resume', validateBody(AnalyzeResumeRequest), async (req, res) => {
  const body = req.body as z.infer<typeof AnalyzeResumeRequest>;
  const { record, report } = await runAnalysis(ctx(req).repo, body);
  res.json({ analysis: record, report });
});

analysisRouter.post('/analyze/job', validateBody(AnalyzeJobRequest), async (req, res) => {
  const body = req.body as z.infer<typeof AnalyzeJobRequest>;
  res.json(await analyzeJob(body.description, { company: body.company, role: body.role, useAI: body.useAI }));
});

analysisRouter.post('/analyze/match', validateBody(MatchRequest), async (req, res) => {
  const body = req.body as z.infer<typeof MatchRequest>;
  const { record, report } = await runAnalysis(ctx(req).repo, { versionId: body.versionId, jobId: body.jobId, jobDescription: body.description, persist: true });
  res.json({ analysis: record, report });
});

/** Local-AI semantic evidence per job requirement (explanation only; never scored). */
analysisRouter.post('/analyze/evidence', validateBody(EvidenceRequest), async (req, res) => {
  res.json(await semanticEvidence(ctx(req).repo, req.body as z.infer<typeof EvidenceRequest>));
});

/** Local-AI qualitative review, filtered so it cannot introduce new facts. */
analysisRouter.post('/analyze/review', validateBody(ReviewRequest), async (req, res) => {
  res.json(await resumeReview(ctx(req).repo, req.body as z.infer<typeof ReviewRequest>));
});

analysisRouter.get('/analysis/:id', async (req, res) => {
  res.json({ analysis: await ctx(req).repo.getAnalysis(pid(req)) });
});

analysisRouter.get('/analyses', async (req, res) => {
  const versionId = typeof req.query.versionId === 'string' ? req.query.versionId : undefined;
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  res.json({ analyses: await ctx(req).repo.listAnalyses({ versionId, limit }) });
});

// ---- optimisation & AI assistance ------------------------------------------------
analysisRouter.post('/optimize/resume', validateBody(OptimizeRequest), async (req, res) => {
  const body = req.body as z.infer<typeof OptimizeRequest>;
  res.json({ plan: await buildOptimizationPlan(ctx(req).repo, body) });
});

analysisRouter.post('/optimize/apply', validateBody(ApplyOptimizationRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ApplyOptimizationRequest>;
  res.json(await applyOptimization(ctx(req).repo, body));
});

analysisRouter.post('/improve/bullet', validateBody(ImproveBulletRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ImproveBulletRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const { job } = await resolveJob(repo, { jobId: body.jobId });
  res.json(await improveBullet(version.document, { bullet: body.bullet, itemId: body.itemId, job }));
});

analysisRouter.post('/generate/summary', validateBody(GenerateSummaryRequest), async (req, res) => {
  const body = req.body as z.infer<typeof GenerateSummaryRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const { job } = await resolveJob(repo, { jobId: body.jobId ?? version.jobId ?? undefined });
  res.json(await generateSummary(version.document, job));
});
