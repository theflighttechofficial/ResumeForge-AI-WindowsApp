import { Router } from 'express';
import { z } from 'zod';
import { ApplySectionRewriteRequest, CoverLetterRequest, SectionRewriteRequest, ToolkitVersionRequest } from '@resumeforge/shared';
import { ctx, validateBody } from '../middleware';
import { resolveJob } from '../services/analysisService';
import { applicationReminders, applySectionRewrite, coverLetter, interviewPrep, rewriteSection, writingCheck } from '../services/toolkitService';

/** Cover letter, section rewrite, writing check, interview prep and application reminders. */
export const toolkitRouter = Router();

toolkitRouter.post('/tools/cover-letter', validateBody(CoverLetterRequest), async (req, res) => {
  const body = req.body as z.infer<typeof CoverLetterRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const jobId = body.jobId ?? version.jobId ?? undefined;
  const { job } = await resolveJob(repo, { jobId });
  const jobRecord = jobId ? await repo.getJob(jobId) : null;
  res.json(await coverLetter(version.document, { job, jobRecord, tone: body.tone, hiringManager: body.hiringManager }));
});

toolkitRouter.post('/tools/writing-check', validateBody(ToolkitVersionRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ToolkitVersionRequest>;
  const version = await ctx(req).repo.getVersion(body.versionId);
  res.json(writingCheck(version.document));
});

toolkitRouter.post('/tools/interview-prep', validateBody(ToolkitVersionRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ToolkitVersionRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const { job } = await resolveJob(repo, { jobId: body.jobId ?? version.jobId ?? undefined });
  res.json(interviewPrep(version.document, job));
});

toolkitRouter.post('/tools/rewrite-section', validateBody(SectionRewriteRequest), async (req, res) => {
  const body = req.body as z.infer<typeof SectionRewriteRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const { job } = await resolveJob(repo, { jobId: body.jobId ?? version.jobId ?? undefined });
  res.json(await rewriteSection(version.document, body.itemId, job));
});

toolkitRouter.post('/tools/rewrite-section/apply', validateBody(ApplySectionRewriteRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ApplySectionRewriteRequest>;
  const repo = ctx(req).repo;
  const version = await repo.getVersion(body.versionId);
  const { doc, applied } = applySectionRewrite(version.document, body.itemId, body.accepted);
  const updated = applied ? await repo.updateVersion(body.versionId, { document: doc, snapshotReason: 'Before section rewrite' }) : version;
  res.json({ applied, resume: updated });
});

toolkitRouter.get('/tools/reminders', async (req, res) => {
  res.json({ reminders: applicationReminders(await ctx(req).repo.listJobs()) });
});
