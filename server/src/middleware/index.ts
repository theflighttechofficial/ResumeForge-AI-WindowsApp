import { randomUUID, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { env } from '../config/env';
import { getRepo } from '../core/storage';
import { verifySessionToken } from '../core/session';
import { verifyAccountSession } from '../core/accounts';
import { AppError, badRequest, forbidden, tooLarge, unauthorized } from '../lib/errors';

/** API paths that work before anyone signs in to a local account. */
const PUBLIC_PATHS = /^\/(config|health|accounts\/?$|accounts\/sign-out$|accounts\/[a-f0-9-]{36}\/(sign-in|recover)$)/;
import { logger } from '../lib/logger';
import type { Repository } from '../repositories/types';

export interface RequestContext {
  repo: Repository;
}

declare module 'express-serve-static-core' {
  interface Request {
    ctx?: RequestContext;
    requestId?: string;
  }
}

export function requestId(): RequestHandler {
  return (req, res, next) => {
    req.requestId = randomUUID();
    res.setHeader('X-Request-Id', req.requestId);
    next();
  };
}

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Protects the local API that the desktop UI talks to:
 *  - only loopback Host headers (blocks DNS-rebinding from web pages),
 *  - only the app's own origin (or none),
 *  - a per-launch secret token that only the app window receives.
 */
export function localGuard(): RequestHandler {
  return (req, _res, next) => {
    const c = env();
    const hostHeader = (req.headers.host ?? '').toLowerCase();
    const host = hostHeader.replace(/:\d+$/, '');
    const origin = req.headers.origin;
    const auth = String(req.headers.authorization ?? '');
    const token = String(req.headers['x-rf-token'] ?? (auth.startsWith('Bearer ') ? auth.slice(7) : ''));

    if (c.edition === 'web') {
      // hosted web edition: optional host allow-list, same-origin only, signed session token
      if (c.publicHosts.length && !c.publicHosts.includes(host) && !LOOPBACK_HOSTS.has(host)) return next(forbidden('Unknown host.'));
      const sameOrigin = origin === `https://${hostHeader}` || origin === `http://${hostHeader}`;
      if (origin && origin !== 'null' && !sameOrigin && !c.allowedOrigins.includes(origin)) return next(forbidden('Origin not allowed.'));
      if (!token || !verifySessionToken(token)) return next(unauthorized('Please sign in with your access code.'));
      req.ctx = { repo: getRepo() };
      return next();
    }

    if (!LOOPBACK_HOSTS.has(host)) return next(forbidden('Requests must come from this computer.'));
    // same-origin requests from the UI served by this core (desktop app) or an allow-listed dev origin
    const sameOrigin = origin === `http://${req.headers.host}`;
    if (origin && origin !== 'null' && !sameOrigin && !c.allowedOrigins.includes(origin)) return next(forbidden('Origin not allowed.'));
    if (!token || !safeEqual(token, c.token)) return next(unauthorized('This request did not come from the ResumeForge app.'));
    if (c.accounts) {
      // local accounts: every request carries the signed-in account's session
      const signedIn = verifyAccountSession(String(req.headers['x-rf-account'] ?? ''));
      if (!signedIn) {
        if (PUBLIC_PATHS.test(req.path)) return next();
        return next(new AppError(401, 'signed_out', 'Please sign in to continue.'));
      }
    }
    req.ctx = { repo: getRepo() };
    next();
  };
}

/** Route param as a plain string (Express 5 types allow string[]). */
export function pid(req: Request, key = 'id'): string {
  const v = req.params[key];
  return Array.isArray(v) ? String(v[0]) : String(v ?? '');
}

export function ctx(req: Request): RequestContext {
  if (!req.ctx) throw unauthorized();
  return req.ctx;
}

/** Validates req.body against a zod schema and replaces it with the parsed value. */
export function validateBody<S extends ZodTypeAny>(schema: S): RequestHandler {
  return (req, _res, next) => {
    const r = schema.safeParse(req.body ?? {});
    if (!r.success) return next(badRequest(r.error.issues[0]?.message ?? 'Invalid request.', r.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }))));
    req.body = r.data as z.infer<S>;
    next();
  };
}

export function uploadSingle(field: string): RequestHandler {
  return (req, res, next) => {
    const max = env().maxUploadMb;
    const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: max * 1024 * 1024, files: 1, fields: 5 } }).single(field);
    upload(req, res, (err: unknown) => {
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(tooLarge(`File is larger than ${max} MB.`));
        return next(badRequest('Upload failed. Please attach a single file.'));
      }
      next(err as Error | undefined);
    });
  };
}

/** Centralised error handler: never leaks stack traces or internals. */
export function errorHandler() {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) {
      if (err.status >= 500) logger.error(err.message, { code: err.code, requestId: req.requestId, path: req.path });
      return res.status(err.status).json({ error: { code: err.code, message: err.message, details: err.status < 500 ? err.details : undefined, requestId: req.requestId } });
    }
    if (err instanceof ZodError) {
      return res.status(400).json({ error: { code: 'bad_request', message: err.issues[0]?.message ?? 'Invalid request.', requestId: req.requestId } });
    }
    const e = err as { type?: string; status?: number };
    if (e?.type === 'entity.too.large') return res.status(413).json({ error: { code: 'payload_too_large', message: 'Request body is too large.' } });
    if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'bad_request', message: 'Malformed JSON body.' } });
    logger.error('unhandled error', { requestId: req.requestId, path: req.path, err: err instanceof Error ? `${err.name}: ${err.message}` : String(err), stack: err instanceof Error ? err.stack : undefined });
    return res.status(500).json({ error: { code: 'internal_error', message: 'Something went wrong. Please try again — details were written to the local log file.', requestId: req.requestId } });
  };
}
