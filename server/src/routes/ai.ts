import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AISettingsSchema, ApiKeyRequest, CLOUD_PROVIDER_IDS, CLOUD_PROVIDERS, type CloudProviderId } from '@resumeforge/shared';
import { ai } from '../ai/aiService';
import { healthCheckTask } from '../ai/tasks';
import { AIError, badRequest, userMessageForAI } from '../lib/errors';
import { validateBody } from '../middleware';

export const aiRouter = Router();

/** Ollama features exist only in the desktop app. */
const localOnly: RequestHandler = (_req, _res, next) => (ai().localAvailable() ? next() : next(badRequest('Local AI is not available in the web edition — it uses Online mode with your API key.')));

aiRouter.get('/status', async (req, res) => {
  await ai().refresh(req.query.refresh === '1');
  res.json({ ai: ai().status() });
});

/** Starts the user's installed Ollama (never installs or downloads anything). */
aiRouter.post('/start', localOnly, async (_req, res) => {
  const ok = await ai().ensureOllamaRunning();
  res.json({ ok, ai: ai().status() });
});

aiRouter.put('/settings', validateBody(AISettingsSchema), async (req, res) => {
  const body = req.body as z.infer<typeof AISettingsSchema>;
  // Online mode sends text to the user's provider: only with their explicit consent
  if (body.provider === 'cloud' && !(body.onlineConsent ?? ai().settings().onlineConsent) && ai().localAvailable()) {
    throw badRequest('Please confirm that resume and job text will be sent to your online AI provider before turning on Online mode.');
  }
  if (body.cloudProvider && !ai().keyFor(body.cloudProvider)) throw badRequest(`Add a ${CLOUD_PROVIDERS[body.cloudProvider].label} API key first.`);
  ai().updateSettings(body);
  await ai().refresh(true);
  res.json({ ai: ai().status() });
});

const Pull = z.object({ model: z.string().trim().min(1).max(80).regex(/^[a-zA-Z0-9._:/-]+$/) });
/** Downloads a model through Ollama — the one action that needs internet, started only by the user. */
aiRouter.post('/pull', localOnly, validateBody(Pull), (req, res) => {
  const { model } = req.body as z.infer<typeof Pull>;
  const s = ai().settings();
  if (model !== s.primaryModel && model !== s.fallbackModel) throw badRequest('Only the primary or lightweight model configured in Settings can be downloaded.');
  res.status(202).json({ pull: ai().startPull(model) });
});
aiRouter.get('/pull', (_req, res) => res.json({ pull: ai().pull() }));
aiRouter.post('/pull/cancel', (_req, res) => {
  ai().cancelPull();
  res.json({ pull: ai().pull() });
});

/** Quick end-to-end check of the local model (used by setup and Settings). */
aiRouter.post('/test', async (_req, res) => {
  try {
    const r = await ai().generate(healthCheckTask, { word: 'resume' }, { cache: false });
    res.json({ ok: r.output.ok === true, model: r.model, tier: r.tier, ms: r.ms, notice: r.notice, ai: ai().status() });
  } catch (err) {
    if (!(err instanceof AIError)) throw err;
    res.json({ ok: false, error: userMessageForAI(err.kind), kind: err.kind, ai: ai().status() });
  }
});

aiRouter.post('/notice/dismiss', (_req, res) => {
  ai().clearNotice();
  res.json({ ai: ai().status() });
});

/**
 * Paste any provider's API key: the core detects the provider, verifies the key with
 * that provider, and stores it encrypted. The key is never returned to the UI.
 */
aiRouter.post('/keys', validateBody(ApiKeyRequest), async (req, res) => {
  const body = req.body as z.infer<typeof ApiKeyRequest>;
  res.json(await ai().addApiKey(body));
});

const providerParam = (v: unknown): CloudProviderId => {
  const id = String(v ?? '') as CloudProviderId;
  if (!(CLOUD_PROVIDER_IDS as readonly string[]).includes(id)) throw badRequest('Unknown provider.');
  return id;
};

/** Re-checks a saved key and refreshes its model list. */
aiRouter.post('/keys/:provider/test', async (req, res) => {
  res.json(await ai().retestApiKey(providerParam(req.params.provider)));
});

aiRouter.delete('/keys/:provider', (req, res) => {
  ai().removeApiKey(providerParam(req.params.provider));
  res.json({ ai: ai().status() });
});
