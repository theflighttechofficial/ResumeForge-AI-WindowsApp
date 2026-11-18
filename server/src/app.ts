import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import type { AppConfig } from '@resumeforge/shared';
import { ai } from './ai/aiService';
import { env } from './config/env';
import { notFound, tooManyRequests, unauthorized } from './lib/errors';
import { allowAttempt, checkAccessCode, issueSessionToken } from './core/session';
import { errorHandler, localGuard, requestId } from './middleware';
import { logger } from './lib/logger';
import { accountRouter } from './routes/account';
import { accountsRouter } from './routes/accounts';
import { currentAccount } from './core/accounts';
import { aiRouter } from './routes/ai';
import { analysisRouter } from './routes/analysis';
import { exportRouter } from './routes/export';
import { jobsRouter } from './routes/jobs';
import { readinessRouter } from './routes/readiness';
import { toolkitRouter } from './routes/toolkit';
import { resumesRouter } from './routes/resumes';

export interface AppOptions {
  /**
   * Serve the built UI from this folder. The desktop app loads it from here
   * (same origin as the API); automated browser tests do the same.
   */
  staticDir?: string;
  /** script injected into index.html in browser-test mode (provides the token like the Electron preload does) */
  bridgeScript?: string;
}

export function createApp(opts: AppOptions = {}) {
  const c = env();
  const app = express();
  app.disable('x-powered-by');
  // behind the hosting platform's proxy, so sign-in rate limiting sees the real client address
  if (c.edition === 'web') app.set('trust proxy', 1);

  app.use(requestId());
  app.use(
    helmet({
      contentSecurityPolicy: {
        useDefaults: true,
        directives: {
          'default-src': ["'self'"],
          'script-src': ["'self'"],
          'style-src': ["'self'", "'unsafe-inline'"],
          'font-src': ["'self'", 'data:'],
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'"],
          'upgrade-insecure-requests': null,
        },
      },
      crossOriginEmbedderPolicy: false,
      // HTTPS is terminated by the hosting platform in the web edition
      hsts: c.edition === 'web' ? { maxAge: 15_552_000 } : false,
    }),
  );
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || c.allowedOrigins.includes(origin)),
      credentials: false,
      allowedHeaders: ['Content-Type', 'X-RF-Token', 'X-RF-Account'],
      exposedHeaders: ['X-ATS-Validation', 'X-Request-Id', 'Content-Disposition'],
      maxAge: 600,
    }),
  );
  app.use(express.json({ limit: '2mb' }));

  // Web edition sign-in (the only route that works without a token)
  if (c.edition === 'web') {
    app.get('/api/session', (_req, res) => res.json({ edition: 'web', signInRequired: true }));
    app.post('/api/session', express.json({ limit: '2kb' }), (req, res, next) => {
      const ip = req.ip ?? req.socket.remoteAddress ?? 'unknown';
      if (!allowAttempt(ip)) return next(tooManyRequests('Too many attempts. Try again in 15 minutes.'));
      const code = typeof req.body?.accessCode === 'string' ? req.body.accessCode.slice(0, 200) : '';
      if (!code || !checkAccessCode(code)) return next(unauthorized('That access code is not correct.'));
      res.setHeader('Cache-Control', 'no-store');
      res.json(issueSessionToken());
    });
  }

  const api = Router();
  // Everything — including config — requires the app's token: no other program
  // or web page on this computer can read or change the user's data.
  api.use(localGuard());
  api.get('/health', (_req, res) => res.json({ ok: true }));
  // UI crashes and failed actions are written to the local log (message and component stack only, no resume content)
  api.post('/client-error', (req, res) => {
    const b = (req.body ?? {}) as { message?: unknown; where?: unknown; stack?: unknown };
    logger.warn('ui error', { where: String(b.where ?? '').slice(0, 80), message: String(b.message ?? '').slice(0, 300), stack: String(b.stack ?? '').split(/\r?\n/).slice(0, 6).join(' | ').slice(0, 600) });
    res.status(204).end();
  });
  api.get('/config', async (req, res) => {
    await ai().refresh();
    const cfg: AppConfig = {
      ai: ai().status(),
      limits: { maxUploadMb: c.maxUploadMb },
      version: c.appVersion,
      dataDir: c.edition === 'web' ? '' : c.dataDir,
      shell: c.shell,
      edition: c.edition,
      accounts: { enabled: c.accounts, current: c.accounts && req.ctx ? currentAccount() : null },
    };
    res.json(cfg);
  });
  api.use('/accounts', accountsRouter);
  api.use('/ai', aiRouter);
  api.use('/resumes', resumesRouter);
  api.use('/jobs', jobsRouter);
  api.use('/export', exportRouter);
  api.use('/', readinessRouter);
  api.use('/', toolkitRouter);
  api.use('/', analysisRouter);
  api.use('/', accountRouter);
  api.use((_req, _res, next) => next(notFound('Endpoint')));
  app.use('/api', api);

  if (opts.staticDir && existsSync(opts.staticDir)) {
    const indexHtml = readFileSync(path.join(opts.staticDir, 'index.html'), 'utf8');
    const html = opts.bridgeScript ? indexHtml.replace('<head>', '<head><script src="/__bridge.js"></script>') : indexHtml;
    if (opts.bridgeScript) app.get('/__bridge.js', (_req, res) => res.type('application/javascript').setHeader('Cache-Control', 'no-store').send(opts.bridgeScript));
    app.use(express.static(opts.staticDir, { index: false }));
    app.get(/^(?!\/api).*/, (_req, res) => res.type('html').setHeader('Cache-Control', 'no-cache').send(html));
  }

  app.use(errorHandler());
  return app;
}
