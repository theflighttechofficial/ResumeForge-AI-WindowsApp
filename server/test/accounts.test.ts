import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_RESUME } from '@resumeforge/shared';
import { ai, initAI } from '../src/ai/aiService';
import { createApp } from '../src/app';
import { resetConfigForTests } from '../src/config/env';
import { resetAccountsForTests, setAccountSwitchHook, signOut } from '../src/core/accounts';
import { closeStorage, getRepo, initStorage } from '../src/core/storage';
import { cpuOnlyRunner, TEST_TOKEN } from './helpers';

const T = { 'X-RF-Token': TEST_TOKEN };
const tmp = () => `/tmp/rf-accounts-${process.pid}-${Math.random().toString(36).slice(2)}`;

async function accountsCore(dataDir = tmp()) {
  await signOut().catch(() => undefined);
  resetAccountsForTests();
  closeStorage();
  resetConfigForTests({ token: TEST_TOKEN, ollamaUrl: 'http://127.0.0.1:9', dataDir, accounts: true });
  await initStorage();
  initAI(() => getRepo(), cpuOnlyRunner);
  setAccountSwitchHook(() => ai().resetForAccount(), 'ai');
  return { app: createApp(), dataDir };
}

afterEach(async () => {
  await signOut().catch(() => undefined);
  resetAccountsForTests();
  closeStorage();
});

const as = (session: string) => ({ ...T, 'X-RF-Account': session });

describe('local accounts', () => {
  it('nothing but sign-in works until someone signs in', async () => {
    const { app } = await accountsCore();
    const cfg = await request(app).get('/api/config').set(T);
    expect(cfg.status).toBe(200);
    expect(cfg.body.accounts).toEqual({ enabled: true, current: null });
    expect((await request(app).get('/api/accounts').set(T)).body).toMatchObject({ enabled: true, accounts: [], current: null, legacyData: false });
    const r = await request(app).get('/api/resumes').set(T);
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe('signed_out');
    // the launch token is still required for everything
    expect((await request(app).get('/api/accounts')).status).toBe(401);
  });

  it('creates an account with a hashed password and a one-time recovery code', async () => {
    const { app, dataDir } = await accountsCore();
    const r = await request(app).post('/api/accounts').set(T).send({ name: 'Varun', password: 'correct horse 42' });
    expect(r.status).toBe(201);
    expect(r.body.account).toMatchObject({ name: 'Varun', initials: 'V' });
    expect(r.body.recoveryCode).toMatch(/^[A-Z2-9]{4}(-[A-Z2-9]{4}){5}$/);
    const registry = readFileSync(path.join(dataDir, 'accounts.json'), 'utf8');
    expect(registry).not.toContain('correct horse 42');
    expect(registry).not.toContain(r.body.recoveryCode);
    expect(JSON.parse(registry).accounts[0].password).toMatchObject({ n: 32768, r: 8, p: 1 });
    expect(existsSync(path.join(dataDir, 'accounts', r.body.account.id, 'data', 'database.sqlite'))).toBe(true);
    const cfg = await request(app).get('/api/config').set(as(r.body.session));
    expect(cfg.body.accounts.current.name).toBe('Varun');
    expect((await request(app).post('/api/accounts').set(T).send({ name: 'varun', password: 'another-password' })).status).toBe(409);
    expect((await request(app).post('/api/accounts').set(T).send({ name: 'Short', password: 'short' })).status).toBe(400);
  });

  it('keeps every account’s data separate', async () => {
    const { app } = await accountsCore();
    const a = (await request(app).post('/api/accounts').set(T).send({ name: 'Asha', password: 'asha-password' })).body;
    const created = await request(app).post('/api/resumes').set(as(a.session)).send({ title: 'Asha resume', document: DEMO_RESUME });
    expect(created.status).toBe(201);
    await request(app).put('/api/ai/settings').set(as(a.session)).send({ temperature: 0.7 });

    const b = (await request(app).post('/api/accounts').set(T).send({ name: 'Bala', password: 'bala-password' })).body;
    // signing in as Bala ended Asha's session
    expect((await request(app).get('/api/resumes').set(as(a.session))).status).toBe(401);
    expect((await request(app).get('/api/resumes').set(as(b.session))).body.resumes).toEqual([]);
    expect((await request(app).get('/api/ai/status').set(as(b.session))).body.ai.settings.temperature).toBe(0.2);
    expect((await request(app).get(`/api/resumes/${created.body.resume.id}`).set(as(b.session))).status).toBe(404);

    const back = await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'asha-password' });
    expect(back.status).toBe(200);
    const list = (await request(app).get('/api/resumes').set(as(back.body.session))).body.resumes;
    expect(list.map((x: { name: string }) => x.name)).toEqual(['Asha resume']);
    expect((await request(app).get('/api/ai/status').set(as(back.body.session))).body.ai.settings.temperature).toBe(0.7);

    await request(app).post('/api/accounts/sign-out').set(T);
    expect((await request(app).get('/api/resumes').set(as(back.body.session))).status).toBe(401);
  });

  it('locks the account after repeated wrong passwords, and the lock survives a restart', async () => {
    const { app, dataDir } = await accountsCore();
    const a = (await request(app).post('/api/accounts').set(T).send({ name: 'Chen', password: 'chen-password' })).body;
    await request(app).post('/api/accounts/sign-out').set(T);
    const wrong = await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'nope-nope' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.error.message).toMatch(/4 attempts left/);
    for (let i = 0; i < 4; i++) await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'nope-nope' });
    const locked = await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'chen-password' });
    expect(locked.status).toBe(429);
    expect(locked.body.error.message).toMatch(/Try again in \d+ seconds/);
    const restarted = await accountsCore(dataDir);
    expect((await request(restarted.app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'chen-password' })).status).toBe(429);
  });

  it('resets a forgotten password with the recovery code (which then changes)', async () => {
    const { app } = await accountsCore();
    const a = (await request(app).post('/api/accounts').set(T).send({ name: 'Dev', password: 'dev-password-1' })).body;
    await request(app).post('/api/accounts/sign-out').set(T);
    expect((await request(app).post(`/api/accounts/${a.account.id}/recover`).set(T).send({ recoveryCode: 'AAAA-BBBB-CCCC-DDDD-EEEE-FFFF', newPassword: 'whatever-123' })).status).toBe(401);
    const r = await request(app).post(`/api/accounts/${a.account.id}/recover`).set(T).send({ recoveryCode: a.recoveryCode.toLowerCase(), newPassword: 'dev-password-2' });
    expect(r.status).toBe(200);
    expect(r.body.recoveryCode).not.toBe(a.recoveryCode);
    await request(app).post('/api/accounts/sign-out').set(T);
    expect((await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'dev-password-1' })).status).toBe(401);
    expect((await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'dev-password-2' })).status).toBe(200);
    // the old recovery code no longer works
    await request(app).post('/api/accounts/sign-out').set(T);
    expect((await request(app).post(`/api/accounts/${a.account.id}/recover`).set(T).send({ recoveryCode: a.recoveryCode, newPassword: 'dev-password-3' })).status).toBe(401);
  });

  it('changes the password, renames, and deletes the account with everything in it', async () => {
    const { app, dataDir } = await accountsCore();
    const a = (await request(app).post('/api/accounts').set(T).send({ name: 'Esha', password: 'esha-password' })).body;
    const H = as(a.session);
    expect((await request(app).post('/api/accounts/current/password').set(T).send({ currentPassword: 'esha-password', newPassword: 'esha-password-2' })).status).toBe(401);
    expect((await request(app).post('/api/accounts/current/password').set(H).send({ currentPassword: 'wrong-one', newPassword: 'esha-password-2' })).status).toBe(401);
    const ch = await request(app).post('/api/accounts/current/password').set(H).send({ currentPassword: 'esha-password', newPassword: 'esha-password-2' });
    expect(ch.body.recoveryCode).toMatch(/-/);
    expect((await request(app).put('/api/accounts/current').set(H).send({ name: 'Esha R', avatar: 5 })).body.account).toMatchObject({ name: 'Esha R', avatar: 5, initials: 'ER' });
    expect((await request(app).delete('/api/accounts/current').set(H).send({ password: 'esha-password', confirm: 'DELETE' })).status).toBe(401);
    expect((await request(app).delete('/api/accounts/current').set(H).send({ password: 'esha-password-2', confirm: 'DELETE' })).status).toBe(204);
    expect(existsSync(path.join(dataDir, 'accounts', a.account.id))).toBe(false);
    expect((await request(app).get('/api/accounts').set(T)).body.accounts).toEqual([]);
  });

  it('moves data saved before accounts existed into the first account', async () => {
    const dataDir = tmp();
    // an install from before accounts: single database under data/
    resetConfigForTests({ token: TEST_TOKEN, ollamaUrl: 'http://127.0.0.1:9', dataDir, accounts: false });
    await initStorage();
    const { id } = await getRepo().createResume('My old resume', DEMO_RESUME, 'builder');
    expect(id).toBeTruthy();
    closeStorage();

    const { app } = await accountsCore(dataDir);
    expect((await request(app).get('/api/accounts').set(T)).body.legacyData).toBe(true);
    const a = await request(app).post('/api/accounts').set(T).send({ name: 'First', password: 'first-password' });
    expect(a.body.importedExistingData).toBe(true);
    const list = (await request(app).get('/api/resumes').set(as(a.body.session))).body.resumes;
    expect(list.map((x: { name: string }) => x.name)).toEqual(['My old resume']);
    expect(existsSync(path.join(dataDir, 'data', 'database.sqlite'))).toBe(false);
    // the second account starts empty
    const b = await request(app).post('/api/accounts').set(T).send({ name: 'Second', password: 'second-password' });
    expect(b.body.importedExistingData).toBe(false);
    expect((await request(app).get('/api/resumes').set(as(b.body.session))).body.resumes).toEqual([]);
  });

  it('signing in again to the open account adds a session; another account ends them all', async () => {
    const { app } = await accountsCore();
    const a = (await request(app).post('/api/accounts').set(T).send({ name: 'Asha', password: 'first pass 1' })).body;
    const a2 = (await request(app).post(`/api/accounts/${a.account.id}/sign-in`).set(T).send({ password: 'first pass 1' })).body.session;
    expect(a2).not.toBe(a.session);
    expect((await request(app).get('/api/resumes').set(as(a.session))).status).toBe(200);
    expect((await request(app).get('/api/resumes').set(as(a2))).status).toBe(200);
    const b = (await request(app).post('/api/accounts').set(T).send({ name: 'Bala', password: 'second pass 2' })).body;
    expect((await request(app).get('/api/resumes').set(as(a.session))).status).toBe(401);
    expect((await request(app).get('/api/resumes').set(as(a2))).status).toBe(401);
    expect((await request(app).get('/api/resumes').set(as(b.session))).status).toBe(200);
    // locking ends every session of the account
    await request(app).post('/api/accounts/sign-out').set(T).send({});
    expect((await request(app).get('/api/resumes').set(as(b.session))).status).toBe(401);
  });
});
