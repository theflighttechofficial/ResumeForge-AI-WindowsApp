import type { CloudProviderId } from '@resumeforge/shared';
import { AIError, userMessageForAI } from '../../lib/errors';
import { createCloudClient, type ClientVariant } from './clients';
import { detectCandidates, pickDefaultModel, providerMeta, providerSpec } from './registry';

export interface VerifiedKey {
  provider: CloudProviderId;
  models: string[];
  defaultModel: string;
  /** valid key with a caveat (no credit, rate limited) */
  note: string | null;
  variant: ClientVariant;
  detectedBy: 'prefix' | 'probe' | 'chosen';
}

export type VerifyOutcome = { ok: true; key: VerifiedKey; tried: CloudProviderId[] } | { ok: false; error: string; tried: CloudProviderId[] };

const LOOPBACK = /^http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/|$)/i;

/** A user's own OpenAI-compatible server: https anywhere, plain http only on this computer (e.g. LM Studio). */
export function checkCustomBaseUrl(url: string): string {
  const u = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\//i.test(u) && !LOOPBACK.test(u)) throw new AIError('unavailable', 'Use an https:// address (plain http is only allowed for a server on this computer).');
  return u;
}

/**
 * Works out which provider an API key belongs to and proves it works by asking that
 * provider for its model list. Keys with a recognisable prefix are only ever sent to
 * that provider. Keys without one are tried against the few providers that issue
 * such keys, one at a time, stopping at the first that accepts it.
 */
export async function verifyApiKey(apiKey: string, opts: { provider?: CloudProviderId; baseUrl?: string | null } = {}): Promise<VerifyOutcome> {
  const key = apiKey.trim();
  let candidates: CloudProviderId[];
  let detectedBy: VerifiedKey['detectedBy'];
  if (opts.provider) {
    candidates = [opts.provider];
    detectedBy = 'chosen';
  } else if (opts.baseUrl) {
    candidates = ['custom'];
    detectedBy = 'chosen';
  } else {
    const d = detectCandidates(key);
    candidates = d.candidates;
    detectedBy = d.byPrefix && d.candidates.length === 1 ? 'prefix' : 'probe';
  }
  const baseUrl = candidates[0] === 'custom' ? checkCustomBaseUrl(opts.baseUrl ?? '') : null;

  const tried: CloudProviderId[] = [];
  let lastError: AIError | null = null;
  for (const provider of candidates) {
    tried.push(provider);
    const variants: ClientVariant[] = provider === 'gemini' && key.startsWith('AQ.') ? ['native', 'openai-compat'] : ['native'];
    for (const variant of variants) {
      const client = createCloudClient(provider, key, { baseUrl, variant });
      const spec = providerSpec(provider, baseUrl);
      try {
        const models = await client.listModels();
        return { ok: true, tried, key: { provider, models, defaultModel: pickDefaultModel(spec, models), note: null, variant, detectedBy } };
      } catch (err) {
        const e = err instanceof AIError ? err : new AIError('unavailable', String((err as Error)?.message ?? err));
        // valid key, but the account cannot be used right now — still the right provider
        if (e.kind === 'online_quota') {
          return { ok: true, tried, key: { provider, models: [], defaultModel: spec.fallbackModel, note: `${providerMeta(provider).label} accepted the key, but reports no credit or a rate limit right now.`, variant, detectedBy } };
        }
        lastError = e;
      }
    }
  }
  const label = providerMeta(tried[tried.length - 1] ?? 'custom').label;
  const error = !lastError
    ? 'This key could not be verified.'
    : lastError.kind === 'online_auth'
      ? candidates.length > 1
        ? `No provider accepted this key (tried ${tried.map((t) => providerMeta(t).label).join(', ')}). Check the key, or choose the provider yourself.`
        : `${label} rejected this key. Check that it was copied completely.`
      : lastError.kind === 'online_unreachable' || lastError.kind === 'timeout'
        ? userMessageForAI(lastError.kind, label)
        : lastError.message;
  return { ok: false, error, tried };
}
