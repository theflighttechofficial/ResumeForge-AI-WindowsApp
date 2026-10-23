import { randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual, type ScryptOptions } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { AccountSummary } from '@resumeforge/shared';
import { dataPaths, env } from '../config/env';
import { AppError, badRequest, conflict, notFound, tooManyRequests, unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';

/**
 * Local accounts (desktop edition).
 *
 * Several people can use ResumeForge on the same Windows PC, each with their own
 * password and their own data. Nothing is online: the account list lives in
 * `accounts.json` in the app's data folder, and every account has its own folder
 * (database, uploaded files, exports, API keys):
 *
 *   <data>/accounts.json
 *   <data>/accounts/<id>/data/database.sqlite
 *   <data>/accounts/<id>/data/resumes/   data/exports/
 *
 * Passwords are hashed with scrypt (N=2^15, r=8, p=1, 16-byte salt). A one-time
 * recovery code (also hashed) lets the user set a new password if they forget it.
 * Repeated wrong passwords lock the account for an increasing time, and the lock
 * survives restarts.
 */

interface Hash {
  salt: string;
  hash: string;
  n: number;
  r: number;
  p: number;
}

interface StoredAccount {
  id: string;
  name: string;
  avatar: number;
  createdAt: string;
  lastSignInAt: string | null;
  password: Hash;
  recovery: Hash;
  failed: { count: number; until: number | null };
}

interface Registry {
  version: 1;
  accounts: StoredAccount[];
}

const SCRYPT = { n: 1 << 15, r: 8, p: 1 };
const KEYLEN = 64;
const MAX_ACCOUNTS = 12;
export const MIN_PASSWORD = 8;
const FREE_ATTEMPTS = 5;
const AVATARS = 8;

function scrypt(secret: string, salt: Buffer, opts: { n: number; r: number; p: number }): Promise<Buffer> {
  const options: ScryptOptions = { N: opts.n, r: opts.r, p: opts.p, maxmem: 128 * opts.n * opts.r * 2 };
  return new Promise((resolve, reject) => scryptCb(secret.normalize('NFKC'), salt, KEYLEN, options, (err, key) => (err ? reject(err) : resolve(key))));
}

async function makeHash(secret: string): Promise<Hash> {
  const salt = randomBytes(16);
  const key = await scrypt(secret, salt, SCRYPT);
  return { salt: salt.toString('base64'), hash: key.toString('base64'), ...SCRYPT };
}

async function checkHash(secret: string, h: Hash): Promise<boolean> {
  const key = await scrypt(secret, Buffer.from(h.salt, 'base64'), h);
  const want = Buffer.from(h.hash, 'base64');
  return key.length === want.length && timingSafeEqual(key, want);
}

/** 24 characters from an unambiguous alphabet, shown as XXXX-XXXX-…  (~120 bits). */
function newRecoveryCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(24);
  const chars = [...bytes].map((b) => alphabet[b % alphabet.length]);
  return Array.from({ length: 6 }, (_, i) => chars.slice(i * 4, i * 4 + 4).join('')).join('-');
}
const normaliseRecovery = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------------------------------------------------------------------------
// registry file
// ---------------------------------------------------------------------------

function registryFile() {
  return path.join(dataPaths().root, 'accounts.json');
}

export function accountDir(id: string) {
  if (!/^[a-f0-9-]{36}$/.test(id)) throw badRequest('Invalid account.');
  return path.join(dataPaths().root, 'accounts', id);
}

/** Storage locations of one account (same layout as the single-user data folder). */
export function accountPaths(id: string) {
  const root = accountDir(id);
  return { root, db: path.join(root, 'data', 'database.sqlite'), resumes: path.join(root, 'data', 'resumes'), exports: path.join(root, 'data', 'exports') };
}

function load(): Registry {
  const file = registryFile();
  if (!existsSync(file)) return { version: 1, accounts: [] };
  try {
    const r = JSON.parse(readFileSync(file, 'utf8')) as Registry;
    if (!Array.isArray(r.accounts)) throw new Error('bad registry');
    return r;
  } catch (err) {
    logger.error('accounts file unreadable', { err: String((err as Error).message) });
    throw new AppError(500, 'accounts_unreadable', 'The account list could not be read. Restore accounts.json from a backup.');
  }
}

function save(r: Registry) {
  const file = registryFile();
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, JSON.stringify(r, null, 2), { mode: 0o600 });
  renameSync(tmp, file);
}

const summary = (a: StoredAccount): AccountSummary => ({
  id: a.id,
  name: a.name,
  avatar: a.avatar,
  initials: a.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?',
  createdAt: a.createdAt,
  lastSignInAt: a.lastSignInAt,
});

// ---------------------------------------------------------------------------
// the signed-in account (one at a time: the desktop app has one window)
// ---------------------------------------------------------------------------

interface Active {
  accountId: string;
  /** sessions of the signed-in account (signing in again to the same account adds one) */
  tokens: Set<string>;
}
let active: Active | null = null;
type Hook = (accountId: string | null) => Promise<void> | void;
const hooks = new Map<string, Hook>();
async function onSwitch(id: string | null) {
  for (const h of hooks.values()) await h(id);
}

/** Storage/AI hooks: open the account's database on sign-in, close it on sign-out, reset caches. */
export function setAccountSwitchHook(fn: Hook, name = 'storage') {
  hooks.set(name, fn);
}

export function accountsEnabled(): boolean {
  return env().accounts;
}

export function activeAccountId(): string | null {
  return active?.accountId ?? null;
}

export function verifyAccountSession(token: string): boolean {
  if (!active || !token) return false;
  const b = Buffer.from(token);
  let ok = false;
  for (const t of active.tokens) {
    const a = Buffer.from(t);
    if (a.length === b.length && timingSafeEqual(a, b)) ok = true;
  }
  return ok;
}

export function currentAccount(): AccountSummary | null {
  if (!active) return null;
  const a = load().accounts.find((x) => x.id === active!.accountId);
  return a ? summary(a) : null;
}

/**
 * Opens an account. Only one account's data is open at a time (one database): signing in to
 * another account closes the current one and ends its sessions. Signing in to the account
 * that is already open just adds a session.
 */
async function activate(id: string): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  if (active?.accountId === id) {
    active.tokens.add(token);
    return token;
  }
  if (active) await signOut();
  await onSwitch(id);
  active = { accountId: id, tokens: new Set([token]) };
  return token;
}

export async function signOut(): Promise<void> {
  if (!active) return;
  active = null;
  await onSwitch(null);
}

// ---------------------------------------------------------------------------
// legacy single-user data (installs from before accounts existed)
// ---------------------------------------------------------------------------

function legacyDataDir() {
  return path.join(dataPaths().root, 'data');
}

export function hasLegacyData(): boolean {
  return existsSync(path.join(legacyDataDir(), 'database.sqlite'));
}

/** Moves the old single-user database, uploads and exports into the first account's folder. */
function adoptLegacyData(id: string) {
  const from = legacyDataDir();
  const to = path.join(accountDir(id), 'data');
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue; // .secret-key / .session-secret stay app-wide
    const src = path.join(from, name);
    const dst = path.join(to, name);
    try {
      renameSync(src, dst);
    } catch {
      cpSync(src, dst, { recursive: true });
      rmSync(src, { recursive: true, force: true });
    }
  }
  logger.info('existing data moved into the first account');
}

// ---------------------------------------------------------------------------
// public operations
// ---------------------------------------------------------------------------

export function listAccounts(): AccountSummary[] {
  return load().accounts.map(summary).sort((a, b) => (b.lastSignInAt ?? b.createdAt).localeCompare(a.lastSignInAt ?? a.createdAt));
}

function cleanName(name: string): string {
  const n = name.replace(/[\u0000-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40) throw badRequest('Enter a name between 1 and 40 characters.');
  return n;
}

function checkPasswordRules(pw: string) {
  if (pw.length < MIN_PASSWORD) throw badRequest(`Use at least ${MIN_PASSWORD} characters for your password.`);
  if (pw.length > 200) throw badRequest('That password is too long.');
}

export async function createAccount(input: { name: string; password: string }): Promise<{ account: AccountSummary; session: string; recoveryCode: string; importedExistingData: boolean }> {
  const name = cleanName(input.name);
  checkPasswordRules(input.password);
  const reg = load();
  if (reg.accounts.length >= MAX_ACCOUNTS) throw badRequest(`This PC already has ${MAX_ACCOUNTS} accounts.`);
  if (reg.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase())) throw conflict('An account with this name already exists on this PC.');
  const recoveryCode = newRecoveryCode();
  const acc: StoredAccount = {
    id: randomUUID(),
    name,
    avatar: reg.accounts.length % AVATARS,
    createdAt: new Date().toISOString(),
    lastSignInAt: new Date().toISOString(),
    password: await makeHash(input.password),
    recovery: await makeHash(normaliseRecovery(recoveryCode)),
    failed: { count: 0, until: null },
  };
  mkdirSync(path.join(accountDir(acc.id), 'data'), { recursive: true });
  const importedExistingData = reg.accounts.length === 0 && hasLegacyData();
  if (importedExistingData) adoptLegacyData(acc.id);
  reg.accounts.push(acc);
  save(reg);
  logger.info('local account created', { accounts: reg.accounts.length });
  const session = await activate(acc.id);
  return { account: summary(acc), session, recoveryCode, importedExistingData };
}

function lockedFor(a: StoredAccount, now = Date.now()): number {
  return a.failed.until && a.failed.until > now ? Math.ceil((a.failed.until - now) / 1000) : 0;
}

function recordFailure(reg: Registry, a: StoredAccount) {
  a.failed.count += 1;
  if (a.failed.count >= FREE_ATTEMPTS) {
    const extra = a.failed.count - FREE_ATTEMPTS;
    a.failed.until = Date.now() + Math.min(30_000 * 2 ** extra, 15 * 60_000);
  }
  save(reg);
}

function lockedError(seconds: number) {
  const wait = seconds >= 90 ? `${Math.ceil(seconds / 60)} minutes` : `${seconds} seconds`;
  return tooManyRequests(`Too many wrong passwords. Try again in ${wait}, or use your recovery code.`);
}

export async function signIn(id: string, password: string): Promise<{ account: AccountSummary; session: string }> {
  const reg = load();
  const a = reg.accounts.find((x) => x.id === id);
  if (!a) throw notFound('Account');
  const wait = lockedFor(a);
  if (wait) throw lockedError(wait);
  if (!(await checkHash(password, a.password))) {
    recordFailure(reg, a);
    const left = FREE_ATTEMPTS - a.failed.count;
    throw unauthorized(left > 0 ? `That password is not correct. ${left} attempt${left === 1 ? '' : 's'} left before a short lock.` : 'That password is not correct.');
  }
  a.failed = { count: 0, until: null };
  a.lastSignInAt = new Date().toISOString();
  save(reg);
  const session = await activate(a.id);
  return { account: summary(a), session };
}

export async function recoverAccount(id: string, recoveryCode: string, newPassword: string): Promise<{ account: AccountSummary; session: string; recoveryCode: string }> {
  checkPasswordRules(newPassword);
  const reg = load();
  const a = reg.accounts.find((x) => x.id === id);
  if (!a) throw notFound('Account');
  const wait = lockedFor(a);
  if (wait && a.failed.count >= FREE_ATTEMPTS + 5) throw lockedError(wait);
  if (!(await checkHash(normaliseRecovery(recoveryCode), a.recovery))) {
    recordFailure(reg, a);
    throw unauthorized('That recovery code is not correct.');
  }
  const next = newRecoveryCode();
  a.password = await makeHash(newPassword);
  a.recovery = await makeHash(normaliseRecovery(next));
  a.failed = { count: 0, until: null };
  a.lastSignInAt = new Date().toISOString();
  save(reg);
  logger.info('account password reset with recovery code');
  const session = await activate(a.id);
  return { account: summary(a), session, recoveryCode: next };
}

function requireActive(reg: Registry): StoredAccount {
  const a = active ? reg.accounts.find((x) => x.id === active!.accountId) : undefined;
  if (!a) throw new AppError(401, 'signed_out', 'Please sign in to continue.');
  return a;
}

export function updateCurrentAccount(patch: { name?: string; avatar?: number }): AccountSummary {
  const reg = load();
  const a = requireActive(reg);
  if (patch.name !== undefined) {
    const name = cleanName(patch.name);
    if (reg.accounts.some((x) => x.id !== a.id && x.name.toLowerCase() === name.toLowerCase())) throw conflict('An account with this name already exists on this PC.');
    a.name = name;
  }
  if (patch.avatar !== undefined) a.avatar = Math.max(0, Math.min(AVATARS - 1, Math.round(patch.avatar)));
  save(reg);
  return summary(a);
}

export async function changePassword(current: string, next: string): Promise<{ recoveryCode: string }> {
  checkPasswordRules(next);
  const reg = load();
  const a = requireActive(reg);
  const wait = lockedFor(a);
  if (wait) throw lockedError(wait);
  if (!(await checkHash(current, a.password))) {
    recordFailure(reg, a);
    throw unauthorized('Your current password is not correct.');
  }
  const code = newRecoveryCode();
  a.password = await makeHash(next);
  a.recovery = await makeHash(normaliseRecovery(code));
  a.failed = { count: 0, until: null };
  save(reg);
  return { recoveryCode: code };
}

/** Deletes the signed-in account and everything stored in it. Cannot be undone. */
export async function deleteCurrentAccount(password: string): Promise<void> {
  const reg = load();
  const a = requireActive(reg);
  if (!(await checkHash(password, a.password))) {
    recordFailure(reg, a);
    throw unauthorized('That password is not correct.');
  }
  await signOut();
  rmSync(accountDir(a.id), { recursive: true, force: true });
  save({ ...reg, accounts: reg.accounts.filter((x) => x.id !== a.id) });
  logger.info('local account deleted');
}

/** Test helper. */
export function resetAccountsForTests() {
  active = null;
}
