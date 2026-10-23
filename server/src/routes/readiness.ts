import { Router } from 'express';
import { z } from 'zod';
import { ApplyChangesRequest, AutoOptimizeRequest, ReadinessRequest, WithFactsRequest } from '@resumeforge/shared';
import { ctx, validateBody } from '../middleware';
import { applyApprovedChanges, autoOptimize, careerOverview, confirmClaims, improveWithFacts, runReadiness } from '../services/readinessService';

export const readinessRouter = Router();

/** ATS Readiness check against a specific job (parsing measured on the exported PDF). */
readinessRouter.post('/readiness/check', validateBody(ReadinessRequest), async (req, res) => {
  res.json(await runReadiness(ctx(req).repo, req.body as z.infer<typeof ReadinessRequest>));
});

/** Optimization loop: at most 3 verified passes. preview=true (default) proposes changes without saving. */
readinessRouter.post('/readiness/optimize', validateBody(AutoOptimizeRequest), async (req, res) => {
  res.json(await autoOptimize(ctx(req).repo, req.body as z.infer<typeof AutoOptimizeRequest>));
});

/** Applies only the changes the user approved from an optimization preview (each re-verified). */
readinessRouter.post('/readiness/apply', validateBody(ApplyChangesRequest), async (req, res) => {
  res.json(await applyApprovedChanges(ctx(req).repo, req.body as z.infer<typeof ApplyChangesRequest>));
});

/** Smart question answers → bullet rebuilt only from the user's facts. */
readinessRouter.post('/improve/with-facts', validateBody(WithFactsRequest), async (req, res) => {
  res.json(await improveWithFacts(ctx(req).repo, req.body as z.infer<typeof WithFactsRequest>));
});

const ConfirmClaims = z.object({ versionId: z.string().min(1).max(64), keys: z.array(z.string().max(160)).min(1).max(100) });
readinessRouter.post('/readiness/claims/confirm', validateBody(ConfirmClaims), async (req, res) => {
  const body = req.body as z.infer<typeof ConfirmClaims>;
  res.json({ version: await confirmClaims(ctx(req).repo, body.versionId, body.keys) });
});

readinessRouter.get('/career/intelligence', async (req, res) => {
  const versionId = typeof req.query.versionId === 'string' && req.query.versionId ? req.query.versionId : undefined;
  res.json(await careerOverview(ctx(req).repo, versionId));
});
