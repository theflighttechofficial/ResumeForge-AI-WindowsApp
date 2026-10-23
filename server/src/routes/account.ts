import { Router } from 'express';
import { z } from 'zod';
import { CLOUD_PROVIDERS, careerIntelligence, analyzeJobDescription, ProfileUpdateRequest, type AnalyticsOverview, type JobIntelligence, type PrivacyInfo } from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { env } from '../config/env';
import { badRequest } from '../lib/errors';
import { logger } from '../lib/logger';
import { ctx, validateBody } from '../middleware';

export const accountRouter = Router();

accountRouter.get('/me', async (req, res) => {
  res.json({ profile: await ctx(req).repo.getProfile() });
});

accountRouter.put('/me', validateBody(ProfileUpdateRequest), async (req, res) => {
  res.json({ profile: await ctx(req).repo.updateProfile(req.body as z.infer<typeof ProfileUpdateRequest>) });
});

/** Everything ResumeForge stores, as one JSON file (the user's own backup). */
accountRouter.get('/me/export', async (req, res) => {
  const data = await ctx(req).repo.exportAllData();
  res.setHeader('Content-Disposition', 'attachment; filename="resumeforge-data-export.json"');
  res.setHeader('Cache-Control', 'private, no-store');
  res.json(data);
});

/** Privacy Center: where data lives and what leaves the computer (nothing). */
accountRouter.get('/privacy', async (req, res) => {
  const cloud = ai().settings().provider === 'cloud' ? ai().activeCloud() : null;
  const online = Boolean(cloud) || (env().edition === 'web');
  const web = env().edition === 'web';
  const info: PrivacyInfo = {
    ai: online ? 'cloud' : 'local',
    cloudVendor: cloud ? CLOUD_PROVIDERS[cloud.provider].vendor : null,
    cloudProvider: cloud ? cloud.connection.label : null,
    cloudLLM: online ? 'enabled' : 'disabled',
    uploads: 'local',
    storageLocation: web ? 'server' : 'local',
    internetRequired: online || web,
    telemetry: 'off',
    edition: env().edition,
    storage: { ...(await ctx(req).repo.storageInfo()), ...(web ? { dataDir: '' } : {}) },
  };
  res.json(info);
});

/** Deletes every resume, job, analysis, upload, export and cached AI result. Cannot be undone. */
accountRouter.delete('/me/data', validateBody(z.object({ confirm: z.literal('DELETE') })), async (req, res) => {
  if ((req.body as { confirm: string }).confirm !== 'DELETE') throw badRequest('Confirmation required.');
  await ctx(req).repo.deleteAllData();
  ai().clearNotice();
  logger.info('all local data deleted by the user');
  res.status(204).end();
});

accountRouter.get('/analytics/overview', async (req, res) => {
  const repo = ctx(req).repo;
  const [analyses, jobs, versions, fixed] = await Promise.all([repo.listAnalyses({ limit: 100 }), repo.listJobs(), repo.listVersions(), repo.countFixedSuggestions()]);
  const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

  // latest check per resume version (analyses are newest first)
  const latest = new Map<string, (typeof analyses)[number]>();
  for (const a of analyses) if (!latest.has(a.versionId)) latest.set(a.versionId, a);
  const existing = new Set(versions.map((v) => v.id));
  const latestChecks = [...latest.values()].filter((a) => existing.has(a.versionId));

  const statusCounts: Record<string, number> = { saved: 0, applied: 0, online_assessment: 0, interview: 0, offer: 0, rejected: 0 };
  for (const j of jobs) statusCounts[j.status] = (statusCounts[j.status] ?? 0) + 1;

  const intel: JobIntelligence[] = [];
  for (const j of jobs) {
    if (j.intelligence) intel.push(j.intelligence);
    else if (j.description.trim().length >= 40) intel.push(analyzeJobDescription({ text: j.description, company: j.company, role: j.role }));
  }
  const master = versions.filter((v) => v.isMaster).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const career = intel.length ? careerIntelligence(master ? (await repo.getVersion(master.id)).document : null, intel) : null;
  const gap = career?.opportunity?.skill ?? career?.gaps[0] ?? null;

  const jobAnalyses = analyses.filter((a) => a.matchScore !== null);
  const out: AnalyticsOverview = {
    atsReadyResumes: latestChecks.filter((a) => a.ready).length,
    averageReadiness: avg(latestChecks.map((a) => a.atsScore)),
    applications: jobs.filter((j) => j.status !== 'saved').length,
    topSkillGap: gap ? { skill: gap.term, jobs: gap.jobs, total: intel.length } : null,
    averageAts: avg(analyses.map((a) => a.atsScore)),
    averageMatch: avg(jobAnalyses.map((a) => a.matchScore as number)),
    jobsAnalyzed: intel.length,
    analysesRun: analyses.length,
    suggestionsFixed: fixed,
    resumes: versions.length,
    scoreHistory: [...analyses].reverse().map((a) => ({ date: a.createdAt, ats: a.atsScore, overall: a.overallScore, versionName: a.versionName })),
    statusCounts,
  };
  res.json(out);
});
