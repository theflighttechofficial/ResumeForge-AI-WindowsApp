import { afterEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { DEMO_RESUME } from '@resumeforge/shared';
import { issueSessionToken, resetAttemptsForTests, resetSessionSecretForTests, verifySessionToken } from '../src/core/session';
import { startCore } from '../src/core/start';
import { resetConfigForTests } from '../src/config/env';
import { setupTestCore } from './helpers';

const CODE = 'correct-horse-battery';

async function webCore(publicHosts: string[] = []) {
  resetSessionSecretForTests();
  resetAttemptsForTests();
  const core = await setupTestCore({ edition: 'web' });
  resetConfigForTests({ ...{ edition: 'web' as const, accessCode: CODE, publicHosts, token: 'unused-desktop-token', dataDir: `/tmp/rf-web-${Math.random().toString(36).slice(2)}` } });
  return core;
}

afterEach(() => {
  resetSessionSecretForTests();
  resetAttemptsForTests();
});

describe('web edition', () => {
  it('refuses to start without an access code', async () => {
    await expect(startCore({ edition: 'web', accessCode: null, port: 0 })).rejects.toThrow(/RF_ACCESS_CODE/);
    resetConfigForTests();
  });

  it('requires signing in with the access code', async () => {
    const { app } = await webCore();
    expect((await request(app).get('/api/health')).status).toBe(401);
    expect((await request(app).get('/api/session')).body).toMatchObject({ edition: 'web', signInRequired: true });
    expect((await request(app).post('/api/session').send({ accessCode: 'wrong-code' })).status).toBe(401);
    const ok = await request(app).post('/api/session').send({ accessCode: CODE });
    expect(ok.status).toBe(200);
    const H = { 'X-RF-Token': ok.body.token };
    expect((await request(app).get('/api/health').set(H)).status).toBe(200);
    // the desktop per-launch token is not accepted on the web
    expect((await request(app).get('/api/health').set('X-RF-Token', 'unused-desktop-token')).status).toBe(401);
    // a tampered token is rejected
    const t = ok.body.token as string;
    expect((await request(app).get('/api/health').set('X-RF-Token', t.slice(0, -2) + (t.endsWith('A') ? 'BB' : 'AA'))).status).toBe(401);
    // works with a real host name and same-origin requests
    const r = await request(app).post('/api/resumes').set(H).set('Host', 'resumeforge.example.com').set('Origin', 'https://resumeforge.example.com').send({ title: 'R', document: DEMO_RESUME });
    expect(r.status).toBe(201);
    expect((await request(app).get('/api/health').set(H).set('Origin', 'https://evil.example.com')).status).toBe(403);
  });

  it('expires sessions and rate-limits guessing', async () => {
    const { app } = await webCore();
    const old = issueSessionToken(Date.now() - 31 * 86_400_000);
    expect(verifySessionToken(old.token)).toBe(false);
    for (let i = 0; i < 10; i++) await request(app).post('/api/session').send({ accessCode: `guess-${i}` });
    expect((await request(app).post('/api/session').send({ accessCode: CODE })).status).toBe(429);
  });

  it('honours the host allow-list', async () => {
    const { app } = await webCore(['resume.example.com']);
    const { token } = issueSessionToken();
    expect((await request(app).get('/api/health').set('X-RF-Token', token).set('Host', 'resume.example.com')).status).toBe(200);
    expect((await request(app).get('/api/health').set('X-RF-Token', token).set('Host', 'other.example.com')).status).toBe(403);
  });

  it('uses Online mode only and hides server paths', async () => {
    const { app } = await webCore();
    const { token } = issueSessionToken();
    const H = { 'X-RF-Token': token };
    const cfg = (await request(app).get('/api/config').set(H)).body;
    expect(cfg.edition).toBe('web');
    expect(cfg.dataDir).toBe('');
    expect(cfg.ai).toMatchObject({ provider: 'cloud', localAvailable: false, state: 'online_not_configured' });
    expect((await request(app).post('/api/ai/pull').set(H).send({ model: 'qwen2.5:1.5b' })).status).toBe(400);
    expect((await request(app).post('/api/ai/start').set(H)).status).toBe(400);
    const privacy = (await request(app).get('/api/privacy').set(H)).body;
    expect(privacy).toMatchObject({ edition: 'web', storageLocation: 'server', ai: 'cloud' });
    expect(privacy.storage.dataDir).toBe('');
  });
});
