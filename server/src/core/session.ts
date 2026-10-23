import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { dataPaths, env } from '../config/env';

/**
 * Web edition sign-in. The site is protected by an access code (RF_ACCESS_CODE);
 * entering it returns a signed session token (HMAC-SHA256, 30 days) that the browser
 * sends as X-RF-Token. The signing secret lives in the data folder, so sessions
 * survive restarts; deleting the file signs everyone out.
 */
const SESSION_DAYS = 30;
let secret: Buffer | null = null;

function signingSecret(): Buffer {
  if (secret) return secret;
  const file = path.join(dataPaths().root, 'data', '.session-secret');
  if (existsSync(file)) {
    const s = Buffer.from(readFileSync(file, 'utf8').trim(), 'base64');
    if (s.length >= 32) return (secret = s);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  secret = randomBytes(32);
  writeFileSync(file, secret.toString('base64'), { mode: 0o600 });
  return secret;
}

export function resetSessionSecretForTests() {
  secret = null;
}

const sign = (payload: string) => createHmac('sha256', signingSecret()).update(payload).digest('base64url');

export function issueSessionToken(now = Date.now()): { token: string; expiresAt: string } {
  const exp = now + SESSION_DAYS * 86_400_000;
  const payload = `s1.${exp}.${randomBytes(9).toString('base64url')}`;
  return { token: `${payload}.${sign(payload)}`, expiresAt: new Date(exp).toISOString() };
}

export function verifySessionToken(token: string, now = Date.now()): boolean {
  const parts = token.split('.');
  if (parts.length !== 4 || parts[0] !== 's1') return false;
  const payload = parts.slice(0, 3).join('.');
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(parts[3]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return false;
  return Number(parts[1]) > now;
}

export function checkAccessCode(code: string): boolean {
  const want = env().accessCode;
  if (!want) return false;
  const a = createHmac('sha256', 'rf').update(code).digest();
  const b = createHmac('sha256', 'rf').update(want).digest();
  return timingSafeEqual(a, b);
}

/** Simple in-memory limiter for sign-in attempts: 10 per 15 minutes per address. */
const attempts = new Map<string, number[]>();
export function allowAttempt(ip: string, now = Date.now()): boolean {
  const recent = (attempts.get(ip) ?? []).filter((t) => now - t < 15 * 60_000);
  if (recent.length >= 10) {
    attempts.set(ip, recent);
    return false;
  }
  recent.push(now);
  attempts.set(ip, recent);
  if (attempts.size > 5000) attempts.clear();
  return true;
}

export function resetAttemptsForTests() {
  attempts.clear();
}
