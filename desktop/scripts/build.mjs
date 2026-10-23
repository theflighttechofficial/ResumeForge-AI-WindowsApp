// Builds the desktop app: the React UI (Vite) and the Electron main/preload bundles (esbuild).
// The local core (server + shared engine) is bundled into main.mjs; npm packages stay
// external and are packaged by electron-builder from node_modules.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const desktop = path.resolve(here, '..');
const root = path.resolve(desktop, '..');
const pkg = JSON.parse(readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const external = ['electron', ...Object.keys(pkg.dependencies ?? {})];

// 1. UI
if (!process.argv.includes('--skip-ui')) {
  execSync('npm run build -w client', { cwd: root, stdio: 'inherit' });
}
const uiDist = path.join(root, 'client', 'dist');
if (!existsSync(path.join(uiDist, 'index.html'))) throw new Error('client/dist is missing — the UI build failed.');
rmSync(path.join(desktop, 'renderer'), { recursive: true, force: true });
cpSync(uiDist, path.join(desktop, 'renderer'), { recursive: true });

// 2. Electron main (ESM) + preload (CommonJS, required for sandboxed preloads)
const common = { bundle: true, platform: 'node', target: 'node22', sourcemap: false, logLevel: 'info', external, legalComments: 'none' };
await build({
  ...common,
  entryPoints: [path.join(desktop, 'src', 'main.ts')],
  outfile: path.join(desktop, 'dist', 'main.mjs'),
  format: 'esm',
  // bundled CommonJS helpers may call require(); give ESM output a real one
  banner: { js: "import { createRequire as __rfCreateRequire } from 'node:module'; const require = __rfCreateRequire(import.meta.url);" },
});
await build({
  ...common,
  entryPoints: [path.join(desktop, 'src', 'preload.ts')],
  outfile: path.join(desktop, 'dist', 'preload.cjs'),
  format: 'cjs',
});
console.log('Desktop build ready: desktop/dist + desktop/renderer');
