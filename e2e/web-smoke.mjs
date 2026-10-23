/**
 * End-to-end test of the WEB edition (self-hosted website): access-code sign-in,
 * web setup (Gemini key), sample data, ATS check, Gemini-powered review, PDF
 * import, privacy and sign-out — served by the real core with a Gemini stand-in.
 *
 *   npm run build -w client && node e2e/web-smoke.mjs        (SHOTS_DIR=… to save screenshots)
 */
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const require = createRequire(process.env.PLAYWRIGHT_FROM ? path.join(process.env.PLAYWRIGHT_FROM, 'x.js') : import.meta.url);
const { chromium } = require('playwright');
const SHOTS = process.env.SHOTS_DIR;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'tsx', 'dist', 'cli.mjs'), path.join(here, 'serve.ts'), '--web'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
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
await context.route('**/*', (route) => {
  const u = route.request().url();
  if (u.startsWith(BASE) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
  external.push(u);
  return route.abort();
});
const shot = async (name) => { if (!SHOTS) return; await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
let failures = 0;
async function step(name, fn) {
  try {
    await fn();
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}\n    ${String(err.message).split('\n').slice(0, 3).join('\n    ')}`);
    await shot(`FAIL-web-${name.replace(/\W+/g, '-')}`);
  }
}

console.log(`ResumeForge WEB edition test against ${BASE}`);

await step('the site is locked until the access code is entered', async () => {
  await page.goto(BASE + '/');
  await page.getByRole('heading', { name: 'Private workspace' }).waitFor();
  await page.getByLabel('Access code').fill('wrong-code');
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('alert').filter({ hasText: 'not correct' }).waitFor();
  await shot('web-01-sign-in');
  await page.getByLabel('Access code').fill(info.accessCode);
  await page.getByRole('button', { name: 'Unlock' }).click();
  await page.getByRole('heading', { name: 'Welcome to ResumeForge AI' }).waitFor();
});

await step('web setup: any provider’s API key instead of Ollama', async () => {
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('heading', { name: 'Choose how AI runs' }).waitFor();
  assert.equal(await page.getByRole('radio', { name: /Local AI/ }).count(), 0, 'local AI offered on the web');
  await page.getByRole('textbox', { name: 'API key' }).fill(info.geminiKey);
  await page.getByText('Looks like Google Gemini').waitFor();
  await page.getByRole('button', { name: /Verify & save key/ }).click();
  await page.getByText(/Google Gemini key verified/).first().waitFor({ timeout: 15_000 });
  await shot('web-02-setup-gemini');
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  await page.getByText(/answered in/).waitFor({ timeout: 15_000 });
  await page.getByRole('button', { name: 'Finish setup' }).click();
  await page.getByRole('button', { name: /AI status: Online AI · Google Gemini/ }).waitFor();
});

await step('sample data, ATS check and Gemini review', async () => {
  await page.getByRole('button', { name: 'Load sample data' }).click();
  await page.waitForURL(/#\/ats\?resume=/);
  await page.getByRole('tab', { name: 'Saved jobs' }).click();
  await page.getByRole('combobox', { name: 'Saved job' }).click();
  await page.getByRole('option', { name: /Frontend Developer/ }).click();
  await page.getByRole('button', { name: 'Check ATS Readiness' }).click();
  await page.getByRole('button', { name: 'Get AI review' }).click({ timeout: 30_000 });
  await page.getByText('Strengths', { exact: true }).waitFor({ timeout: 30_000 });
  await shot('web-03-ats-review');
});

await step('PDF import works on the web edition', async () => {
  await page.goto(`${BASE}/#/resumes/import`);
  const uploaded = page.waitForResponse((r) => r.url().includes('/api/resumes/upload'));
  await page.getByLabel('Upload resume file').setInputFiles(path.join(root, 'server', 'test', 'fixtures', 'resumes', 'canva-sidebar.pdf'));
  const parsed = await (await uploaded).json();
  await page.getByRole('heading', { name: 'Review parsed content' }).waitFor({ timeout: 30_000 });
  assert.equal(parsed.document.personal.name, 'Priya Raman');
  assert.deepEqual(parsed.document.experience.map((e) => e.company), ['Acme Analytics Pvt Ltd', 'Zeta Systems']);
});

await step('privacy center describes the web edition', async () => {
  await page.goto(`${BASE}/#/settings?tab=privacy`);
  await page.getByText('Database on your own ResumeForge server').waitFor();
  await page.getByText(/Online — Google with your API key/).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Hardware' }).count(), 0);
  assert.equal(await page.getByRole('button', { name: 'Account', exact: true }).count(), 0);
  await shot('web-04-privacy');
});

await step('sign out locks the site again', async () => {
  await page.goto(`${BASE}/#/settings?tab=about`);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await page.getByRole('heading', { name: 'Private workspace' }).waitFor();
  const r = await fetch(`${BASE}/api/resumes`);
  assert.equal(r.status, 401);
});

await step('no browser requests left the site', async () => assert.deepEqual(external, []));
await step('no uncaught page errors', async () => assert.deepEqual(pageErrors, []));

await browser.close();
server.kill('SIGTERM');
console.log(failures ? `\n${failures} step(s) failed` : '\nAll steps passed');
process.exit(failures ? 1 : 0);
