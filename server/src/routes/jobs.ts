import { Router } from 'express';
import { z } from 'zod';
import { JobUpsertRequest } from '@resumeforge/shared';
import { ctx, pid, validateBody } from '../middleware';
import { analyzeJob } from '../services/jobService';

export const jobsRouter = Router();
type JobBody = z.infer<typeof JobUpsertRequest>;

const wantsAI = (q: unknown) => q === '1' || q === 'true';

jobsRouter.get('/', async (req, res) => {
  res.json({ jobs: await ctx(req).repo.listJobs() });
});

jobsRouter.get('/:id', async (req, res) => {
  res.json({ job: await ctx(req).repo.getJob(pid(req)) });
});

jobsRouter.post('/', validateBody(JobUpsertRequest), async (req, res) => {
  const body = req.body as JobBody;
  const intel = body.description.trim().length >= 40 ? await analyzeJob(body.description, { company: body.company, role: body.role, useAI: wantsAI(req.query.ai) }) : null;
  const job = await ctx(req).repo.createJob({
    ...body,
    company: body.company || intel?.intelligence.company || '',
    role: body.role || intel?.intelligence.role || '',
    intelligence: intel?.intelligence ?? null,
  });
  res.status(201).json({ job, aiUsed: intel?.aiUsed ?? false, aiModel: intel?.aiModel ?? null, notice: intel?.notice ?? null });
});

jobsRouter.put('/:id', validateBody(JobUpsertRequest.partial()), async (req, res) => {
  const body = req.body as Partial<JobBody>;
  const repo = ctx(req).repo;
  const current = await repo.getJob(pid(req));
  let intelligence;
  if (body.description !== undefined && body.description !== current.description) {
    intelligence = body.description.trim().length >= 40
      ? (await analyzeJob(body.description, { company: body.company ?? current.company, role: body.role ?? current.role, useAI: wantsAI(req.query.ai) })).intelligence
      : null;
  }
  res.json({ job: await repo.updateJob(pid(req), { ...body, ...(intelligence !== undefined ? { intelligence } : {}) }) });
});

jobsRouter.delete('/:id', async (req, res) => {
  await ctx(req).repo.deleteJob(pid(req));
  res.status(204).end();
});
