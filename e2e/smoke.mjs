/**
 * End-to-end test of the desktop UI in Chromium, served by the real local core
 * (same code the Windows app runs) with a stand-in for Ollama.
 *
 *   setup wizard → sample data → ATS Analyzer (job-specific) → Learn More prompt
 *   (PII removed) → local AI review → Optimize with approval (preview → apply →
 *   before/after, master untouched) → Job Matcher + semantic evidence →
 *   Applications → Career Intelligence → Learn → Settings / Privacy Center →
 *   offline mode → export with ATS validation
 *
 * Every network request the page makes is recorded; anything that is not the local
 * core on 127.0.0.1 fails the test (offline-first / no cloud calls).
 *
 *   npm run build -w client && node e2e/smoke.mjs        (SHOTS_DIR=… to save screenshots)
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(process.env.PLAYWRIGHT_FROM ? path.join(process.env.PLAYWRIGHT_FROM, 'x.js') : import.meta.url);
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

// ---- start the core -------------------------------------------------------------------
const server = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(here, 'serve.ts')], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
const info = await new Promise((resolve, reject) => {
  let buf = '';
  const t = setTimeout(() => reject(new Error('core did not start')), 60_000);
  server.stdout.on('data', (d) => {
    buf += d;
    for (const line of buf.split('\n')) if (line.startsWith('{"url"')) { clearTimeout(t); resolve(JSON.parse(line)); }
  });
  server.stderr.on('data', (d) => { if (process.env.DEBUG) process.stderr.write(d); });
  server.on('exit', (c) => reject(new Error(`core exited (${c})`)));
});
const BASE = info.url;

const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
const pageErrors = [];
const external = [];
page.on('pageerror', (e) => pageErrors.push(e.message));
// offline-first: the UI may only talk to the local core
await context.route('**/*', (route) => {
  const u = route.request().url();
  if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
  external.push(u);
  return route.abort();
});

// let entrance animations finish so screenshots show the settled page
const shot = async (name) => { if (!SHOTS) return; await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}\n    ${String(err.message).split('\n').slice(0, 3).join('\n    ')}`);
    await shot(`FAIL-${name.replace(/\W+/g, '-')}`);
  }
}
// Test-side API calls sign in to the same local account as the window (a second session of that account).
const PASSWORD = 'correct horse 42';
let session = '';
let accountId = '';
const raw = (p, init = {}) => fetch(`${BASE}/api${p}`, { ...init, headers: { 'X-RF-Token': info.token, 'content-type': 'application/json', ...(session ? { 'X-RF-Account': session } : {}), ...(init.headers ?? {}) } });
async function signInApi(id = accountId, password = PASSWORD) {
  const r = await fetch(`${BASE}/api/accounts/${id}/sign-in`, { method: 'POST', headers: { 'X-RF-Token': info.token, 'content-type': 'application/json' }, body: JSON.stringify({ password }) });
  session = (await r.json()).session;
}
const api = async (p, init = {}) => {
  let r = await raw(p, init);
  if (r.status === 401 && accountId) { await signInApi(); r = await raw(p, init); }
  return r.status === 204 ? null : r.json();
};

console.log(`ResumeForge desktop UI test against ${BASE}`);

await step('first run: create a local account (password + recovery code)', async () => {
  await page.goto(BASE + '/');
  const form = page.getByRole('form', { name: 'Create account' });
  await form.waitFor();
  await shot('00-create-account');
  await page.getByLabel('Your name').fill('Priya Raman');
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Confirm password').fill('different pass');
  await page.getByText('The passwords don’t match.').waitFor();
  await page.getByLabel('Confirm password').fill(PASSWORD);
  const created = page.waitForResponse((r) => r.url().endsWith('/api/accounts') && r.request().method() === 'POST');
  await page.getByRole('button', { name: 'Create account' }).click();
  const body = await (await created).json();
  accountId = body.account.id;
  await page.getByText('Save your recovery code').waitFor();
  const code = await page.getByLabel('Recovery code', { exact: true }).innerText();
  assert.match(code.replace(/\s+/g, ''), /^([A-Z2-9]{4}){6}$/);
  await shot('00b-recovery-code');
  assert.equal(await page.getByRole('button', { name: /Continue/ }).isDisabled(), true, 'can continue without saving the code');
  await page.getByLabel('I saved my recovery code somewhere safe').check();
  await page.getByRole('button', { name: /Continue/ }).click();
  await signInApi();
});

await step('first run opens the setup wizard', async () => {
  await page.getByLabel('Your name (optional)').waitFor();
  await page.getByLabel('Your name (optional)').fill('Priya Raman');
  await shot('01-setup-welcome');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'System check' }).waitFor();
  await page.getByText('Recommended:').waitFor();
  await shot('02-setup-system-check');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Ollama running').waitFor();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByText('Qwen3 4B').first().waitFor();
  await shot('03-setup-models');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  await page.getByText(/The local AI answered in/).waitFor();
  await shot('04-setup-test');
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.getByRole('heading', { name: 'Welcome, Priya' }).waitFor();
});

await step('AI status pill shows the local model', async () => {
  await page.getByRole('button', { name: /AI status: Lightweight AI mode/ }).click();
  await page.getByText('Nothing leaves this computer').waitFor();
  await shot('05-ai-status');
  await page.keyboard.press('Escape');
});

let versionId = '';
await step('sample data loads and opens the ATS Analyzer', async () => {
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await page.waitForURL(/#\/ats\?resume=/);
  versionId = new URL(page.url().replace('#/', '')).searchParams.get('resume');
  assert.ok(versionId);
});

await step('job-specific ATS readiness check', async () => {
  await page.getByRole('tab', { name: 'Saved jobs' }).click();
  await page.getByRole('combobox', { name: 'Saved job' }).click();
  await page.getByRole('option').first().click();
  await page.getByRole('button', { name: 'Check ATS Readiness' }).click();
  await page.getByText(/What’s blocking 80\+|Nothing is blocking/).first().waitFor({ timeout: 30_000 });
  await page.getByText('Critical', { exact: true }).first().waitFor();
  await shot('06-ats-analyzer');
});

await step('Learn More prompt removes personal details', async () => {
  await page.getByRole('button', { name: 'Learn More with ChatGPT' }).first().click();
  const text = await page.getByLabel('Generated prompt').inputValue();
  assert.ok(!/alex\.kumar@example\.com|98765|Alex Kumar/.test(text), 'prompt contains personal data');
  await shot('07-learn-more-prompt');
  await page.getByRole('switch', { name: 'Include my personal details' }).click();
  await page.keyboard.press('Escape');
});

await step('local AI review (filtered, never changes the score)', async () => {
  await page.getByRole('button', { name: 'Get AI review' }).click();
  await page.getByText('Strengths', { exact: true }).waitFor({ timeout: 30_000 });
  assert.equal(await page.getByText('Say the model reached 95% accuracy.').count(), 0, 'invented metric was not filtered');
  assert.equal(await page.getByText('Underwater Basket Weaving').count(), 0, 'non-job keyword was not filtered');
  await page.getByText('Local AI review').scrollIntoViewIfNeeded();
  await shot('08-ai-review');
});

let jobId = '';
await step('Optimize with approval: preview saves nothing, apply creates a tailored copy', async () => {
  const before = (await api(`/resumes/${versionId}`)).resume.document;
  const countBefore = (await api('/resumes')).resumes.length;
  await page.getByRole('button', { name: 'Optimize with approval' }).click();
  await page.waitForURL(/#\/optimize\?resume=.*&job=/);
  jobId = new URL(page.url().replace('#/', '')).searchParams.get('job');
  await page.getByRole('button', { name: 'Propose changes' }).click();
  await page.getByText(/Proposed changes \(\d+\)/).waitFor({ timeout: 60_000 });
  assert.equal((await api('/resumes')).resumes.length, countBefore, 'preview saved something');
  await shot('09-optimize-preview');
  const boxes = page.getByRole('checkbox', { name: /^Apply:/ });
  const n = await boxes.count();
  assert.ok(n > 0);
  if (n > 1) await boxes.nth(n - 1).uncheck();
  await page.getByRole('button', { name: /Apply \d+ approved change/ }).click();
  await page.getByText(/Saved as tailored version/).waitFor({ timeout: 60_000 });
  await page.getByText('Category changes').waitFor();
  await shot('10-optimize-applied');
  const after = (await api(`/resumes/${versionId}`)).resume.document;
  assert.deepEqual(after.experience, before.experience, 'master resume was changed');
  assert.equal((await api('/resumes')).resumes.length, countBefore + 1);
});

await step('Job Matcher with semantic evidence', async () => {
  await page.goto(`${BASE}/#/match?resume=${versionId}&job=${jobId}`);
  await page.getByRole('button', { name: 'Match resume to job' }).click();
  await page.getByText('Job Match', { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByRole('button', { name: 'Find evidence' }).click();
  await page.getByText('Strong evidence').first().waitFor({ timeout: 30_000 });
  await page.getByRole('heading', { name: 'Semantic evidence' }).scrollIntoViewIfNeeded();
  await shot('11-job-matcher-evidence');
});

await step('Applications tracker with all statuses', async () => {
  await page.goto(`${BASE}/#/applications`);
  for (const s of ['Saved', 'Applied', 'Online Assessment', 'Interview', 'Offer', 'Rejected']) await page.locator('main').getByText(new RegExp(`^${s}\\s*\\d+$`)).first().waitFor();
  await page.getByRole('button', { name: 'Add job' }).click();
  await page.getByLabel('Company').fill('Acme Robotics');
  await page.getByLabel('Role').fill('Data Analyst Intern');
  await page.getByRole('combobox', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Interview' }).click();
  await page.getByLabel('Interview').fill('2026-10-20T10:30');
  await page.getByRole('button', { name: 'Add job', exact: true }).last().click();
  await page.getByText('Data Analyst Intern').waitFor();
  await shot('12-applications');
});

await step('Dashboard metrics', async () => {
  await page.goto(`${BASE}/#/`);
  await page.getByText('ATS Ready resumes').waitFor();
  await page.getByText('Top skill gap').waitFor();
  await page.getByText(/Requested in \d+ of \d+ jobs/).waitFor();
  await shot('13-dashboard');
});

await step('Career Intelligence summary', async () => {
  await page.goto(`${BASE}/#/career`);
  await page.getByText(/You analyzed/).waitFor();
  await page.getByText(/biggest recurring skill gap/).waitFor();
  await shot('14-career');
});

await step('Learn section', async () => {
  await page.goto(`${BASE}/#/learn`);
  await page.getByText('The STAR method').waitFor();
  await page.getByRole('button', { name: /Keywords that matter/ }).click();
  await shot('15-learn');
});

await step('Settings: local AI, hardware, privacy, resume defaults', async () => {
  await page.goto(`${BASE}/#/settings?tab=ai`);
  await page.getByText('AI behaviour').waitFor();
  await shot('16-settings-ai');
  await page.getByRole('button', { name: 'Privacy & data' }).click();
  await page.getByText('Privacy Center').waitFor();
  await page.getByText('Off — nothing is sent to any AI service').waitFor();
  await shot('17-privacy-center');
  await page.getByRole('button', { name: 'Resume defaults' }).click();
  await page.getByRole('combobox', { name: 'Margins' }).waitFor();
  await page.getByRole('button', { name: 'Account', exact: true }).click();
  await page.getByText('Lock automatically').waitFor();
  await shot('16b-settings-account');
});

await step('export PDF re-validates for ATS safety', async () => {
  await page.goto(`${BASE}/#/resumes/${versionId}/preview`);
  await page.getByRole('button', { name: 'Export' }).first().click();
  const dl = page.waitForEvent('download');
  await page.getByRole('menuitem', { name: /PDF/ }).click();
  const d = await dl;
  assert.match(d.suggestedFilename(), /\.pdf$/);
  await page.getByText(/passed \d+\/\d+ ATS checks/).waitFor();
});

const NO_CRASH = async () => assert.equal(await page.getByText('Something went wrong on this page').count(), 0, 'page crashed');

await step('import a two-column LaTeX PDF in the right reading order', async () => {
  await page.goto(`${BASE}/#/resumes/import`);
  const uploaded = page.waitForResponse((r) => r.url().includes('/api/resumes/upload'));
  await page.getByLabel('Upload resume file').setInputFiles(path.join(root, 'server', 'test', 'fixtures', 'resumes', 'latex-two-column.pdf'));
  const parsed = await (await uploaded).json();
  await page.getByRole('heading', { name: 'Review parsed content' }).waitFor({ timeout: 30_000 });
  assert.equal(await page.locator('#pi-name').inputValue(), 'Priya Raman');
  await page.getByText(/Reading quality \d+\/100/).waitFor();
  assert.deepEqual(parsed.document.experience.map((e) => e.company), ['Acme Analytics Pvt Ltd', 'Zeta Systems']);
  assert.deepEqual(parsed.document.experience.map((e) => e.bullets.length), [3, 2]);
  assert.deepEqual(parsed.document.projects.map((p) => p.name), ['ResumeLens', 'CropCast']);
  await shot('20-import-review');
  await page.getByRole('button', { name: 'Save & run full analysis' }).click();
  await page.waitForURL(/#\/analysis\//);
  await page.getByText('Something went wrong on this page').waitFor({ state: 'detached', timeout: 2000 }).catch(() => undefined);
  await NO_CRASH();
});

await step('builder keeps each resume separate when switching between them', async () => {
  const list = (await api('/resumes')).resumes;
  const [a, b] = [list.find((r) => r.isMaster && /sample/i.test(r.name)) ?? list[0], list.find((r) => !r.isMaster) ?? list[1]];
  const aName = (await api(`/resumes/${a.id}`)).resume.document.personal.name;
  const bBefore = (await api(`/resumes/${b.id}`)).resume.document;
  await page.goto(`${BASE}/#/resumes/${a.id}/edit`);
  await page.locator('#pi-name').waitFor();
  await page.locator('#pi-name').fill(`${aName} QA`);
  await page.getByText('Saved', { exact: true }).waitFor({ timeout: 10_000 });
  // switch resume without reloading the app
  await page.evaluate((id) => { window.location.hash = `#/resumes/${id}/edit`; }, b.id);
  await page.waitForFunction((n) => document.querySelector('#pi-name')?.value === n, bBefore.personal.name, { timeout: 10_000 });
  await page.waitForTimeout(1500);
  const aAfter = (await api(`/resumes/${a.id}`)).resume.document;
  const bAfter = (await api(`/resumes/${b.id}`)).resume.document;
  assert.equal(aAfter.personal.name, `${aName} QA`);
  assert.deepEqual(bAfter, bBefore, 'the other resume was modified');
  await shot('21-builder');
});

await step('every page opens without errors', async () => {
  const list = (await api('/resumes')).resumes;
  const id = list[0].id;
  const routes = ['/', '/resumes', '/builder', `/resumes/${id}/preview`, `/resumes/${id}/edit`, `/analysis/${id}`, '/ats', '/match', '/optimize', '/applications', '/career', '/analytics', '/learn', '/help', '/settings', '/settings?tab=account', '/settings?tab=general', '/settings?tab=appearance', '/settings?tab=ai', '/settings?tab=hardware', '/settings?tab=privacy', '/settings?tab=resume', '/settings?tab=about', '/resumes/import'];
  for (const r of routes) {
    await page.goto(`${BASE}/#${r}`);
    await page.locator('main h1, main #pi-name, main h2').first().waitFor({ timeout: 15_000 });
    await page.waitForTimeout(300);
    await NO_CRASH();
  }
  await page.goto(`${BASE}/#/resumes`);
  await page.getByText('Resumes & versions').waitFor();
  await shot('22-my-resumes');
});

await step('Online mode: any provider’s API key is detected and verified', async () => {
  await page.goto(`${BASE}/#/settings?tab=ai`);
  await page.getByRole('radio', { name: /Online mode/ }).click();
  await page.getByText('Please confirm the Online mode notice first.').waitFor();
  await page.getByLabel('I understand what Online mode sends to the AI provider').check();
  await page.getByRole('radio', { name: /Online mode/ }).click();
  const keyBox = page.getByRole('textbox', { name: 'API key' });
  // a wrong key is rejected by the provider it belongs to
  await keyBox.fill('sk-proj-wrongKey' + 'T3BlbkFJ' + 'zzzzzzzzzzzzzzzzzzzzzzzz');
  await page.getByText('Looks like OpenAI').waitFor();
  await page.getByRole('button', { name: /Verify & save key/ }).click();
  await page.getByText('OpenAI rejected this key. Check that it was copied completely.').waitFor({ timeout: 15_000 });
  // OpenAI
  await keyBox.fill(info.openaiKey);
  await page.getByRole('button', { name: /Verify & save key/ }).click();
  await page.getByText('OpenAI key verified', { exact: false }).first().waitFor({ timeout: 15_000 });
  await page.getByText(/Recognised from the key format · using gpt-6-luna/).waitFor();
  await page.getByRole('button', { name: /AI status: Online AI · OpenAI/ }).waitFor();
  let st = (await api('/ai/status')).ai;
  assert.equal(st.provider, 'cloud');
  assert.equal(st.online.provider, 'openai');
  assert.equal(st.online.model, 'gpt-6-luna');
  assert.ok(!st.online.connections[0].models.includes('whisper-1'), 'non-chat models offered');
  // Anthropic Claude as a second key, then switch to it
  await page.getByRole('button', { name: 'Add another API key' }).click();
  await keyBox.fill(info.anthropicKey);
  await page.getByRole('button', { name: /Verify & save key/ }).click();
  await page.getByText(/Anthropic Claude key verified/).first().waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Use', exact: true }).click();
  await page.getByRole('button', { name: /AI status: Online AI · Anthropic Claude/ }).waitFor();
  st = (await api('/ai/status')).ai;
  assert.equal(st.online.provider, 'anthropic');
  const json = JSON.stringify(st);
  assert.ok(!json.includes(info.openaiKey) && !json.includes(info.anthropicKey), 'API key leaked to the UI');
  await page.getByText('Where AI runs').scrollIntoViewIfNeeded();
  await shot('23-online-mode');
  await page.getByRole('button', { name: 'Privacy & data' }).click();
  await page.getByText(/Enabled by you \(Online mode\)/).waitFor();
  await page.getByText(/Online — Anthropic with your API key/).waitFor();
  await shot('24-privacy-online');
  // AI features now run through Claude
  await page.goto(`${BASE}/#/ats`);
  await page.getByRole('tab', { name: 'Saved jobs' }).click();
  await page.getByRole('combobox', { name: 'Saved job' }).click();
  await page.getByRole('option', { name: /Frontend Developer/ }).click();
  await page.getByRole('button', { name: 'Check ATS Readiness' }).click();
  await page.getByRole('button', { name: /Get AI review|Review again/ }).click({ timeout: 30_000 });
  await page.getByText('Strengths', { exact: true }).waitFor({ timeout: 30_000 });
  await page.getByText(/AI review · Anthropic Claude/).waitFor();
  // back to Local AI
  await page.goto(`${BASE}/#/settings?tab=ai`);
  await page.getByRole('radio', { name: /Local AI \(Ollama\)/ }).click();
  await page.getByRole('button', { name: /AI status: Lightweight AI mode/ }).waitFor();
});

await step('ATS fixes are ranked by measured score gain', async () => {
  await page.goto(`${BASE}/#/ats?resume=${versionId}`);
  await page.getByRole('tab', { name: 'Saved jobs' }).click();
  await page.getByRole('combobox', { name: 'Saved job' }).click();
  await page.getByRole('option', { name: /Frontend Developer/ }).click();
  await page.getByRole('button', { name: 'Check ATS Readiness' }).click();
  await page.getByText('Fastest path to a higher score').waitFor({ timeout: 30_000 });
  await page.getByText('Fastest path to a higher score').scrollIntoViewIfNeeded();
  await page.waitForTimeout(800);
  await shot('25-fix-plan');
  await page.getByText('Highest-impact changes').waitFor();
  assert.ok((await page.getByText(/\+\d+(\.\d)? (ATS|Overall|Match)/).count()) > 0, 'no measured gains shown');
});

await step('command palette (Ctrl+K) finds pages, resumes and actions', async () => {
  await page.goto(`${BASE}/#/`);
  await page.getByText('ATS Ready resumes').waitFor();
  await page.keyboard.press('Control+k');
  const search = page.getByRole('combobox', { name: 'Search' });
  await search.waitFor();
  await search.fill('sample');
  await page.getByRole('option', { name: /Software Engineer Resume \(sample\)/ }).first().waitFor();
  await shot('26-command-palette');
  await page.keyboard.press('Enter');
  await page.waitForURL(/#\/resumes\/[^/]+\/edit/);
  await page.keyboard.press('Control+k');
  await search.fill('job matcher');
  await page.keyboard.press('Enter');
  await page.waitForURL(/#\/match/);
});

await step('lock (Ctrl+L) and sign back in; wrong passwords are refused', async () => {
  await page.goto(`${BASE}/#/`);
  await page.getByText('ATS Ready resumes').waitFor();
  await page.keyboard.press('Control+l');
  const pw = page.getByLabel('Password for Priya Raman');
  await pw.waitFor();
  assert.equal((await raw('/resumes')).status, 401, 'data readable while locked');
  await pw.fill('not my password');
  await page.keyboard.press('Enter');
  await page.getByRole('alert').filter({ hasText: 'not correct' }).waitFor();
  await shot('27-lock-screen');
  await pw.fill(PASSWORD);
  await page.keyboard.press('Enter');
  await page.getByText('ATS Ready resumes').waitFor();
  await signInApi();
});

await step('a second account on the same PC sees none of the first account’s data', async () => {
  const mine = (await api('/resumes')).resumes.length;
  assert.ok(mine > 0);
  await page.getByRole('button', { name: /Account: Priya Raman/ }).click();
  await page.getByRole('button', { name: 'Switch account' }).click();
  await page.getByRole('heading', { name: 'Who’s using ResumeForge?' }).waitFor();
  await page.getByRole('button', { name: 'Add account' }).first().click();
  await page.getByLabel('Your name').fill('Arjun');
  await page.getByLabel('Password', { exact: true }).fill('arjun pass 7');
  await page.getByLabel('Confirm password').fill('arjun pass 7');
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('I saved my recovery code somewhere safe').check();
  await page.getByRole('button', { name: /Continue/ }).click();
  await page.getByRole('button', { name: /Skip setup/ }).click();
  await page.getByText('No resumes yet').waitFor();
  await page.getByRole('button', { name: /Account: Arjun/ }).waitFor();
  await page.getByRole('link', { name: 'My Resumes' }).click();
  await page.getByText('Resumes & versions').waitFor();
  assert.equal(await page.getByText('Software Engineer Resume (sample)').count(), 0, 'another account’s resume is visible');
  await shot('28-second-account');
  // back to Priya: her data is all there
  await page.keyboard.press('Control+l');
  await page.getByLabel('Password for Arjun').waitFor();
  await page.getByRole('button', { name: 'Priya Raman' }).click();
  await page.getByLabel('Password for Priya Raman').fill(PASSWORD);
  await page.keyboard.press('Enter');
  await page.getByText('ATS Ready resumes').waitFor();
  await signInApi();
  assert.equal((await api('/resumes')).resumes.length, mine);
});

await step('offline mode keeps working', async () => {
  // Internet off (loopback still works, exactly like a real offline Windows PC; all external traffic is already blocked above).
  await page.goto(`${BASE}/#/`);
  await page.evaluate(() => { Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => false }); window.dispatchEvent(new Event('offline')); });
  await page.getByText('Offline Mode').first().waitFor();
  await page.getByRole('link', { name: 'My Resumes' }).click();
  await page.getByText('Resumes & versions').waitFor();
  await page.getByRole('button', { name: /AI status/ }).click();
  await page.getByText('Offline Mode — Local AI continues to work').waitFor();
  await shot('18-offline');
  await page.keyboard.press('Escape');
});

await step('dark theme', async () => {
  await page.goto(`${BASE}/#/settings?tab=appearance`);
  await page.getByRole('radio', { name: /Dark/ }).click();
  await page.goto(`${BASE}/#/`);
  await page.getByText('ATS Ready resumes').waitFor();
  await shot('19-dashboard-dark');
});

await step('no network requests left this computer', async () => {
  assert.deepEqual(external, []);
});

await step('no uncaught page errors', async () => {
  assert.deepEqual(pageErrors, []);
});

await browser.close();
server.kill('SIGTERM');
console.log(failures ? `\n${failures} step(s) failed` : '\nAll steps passed');
process.exit(failures ? 1 : 0);
