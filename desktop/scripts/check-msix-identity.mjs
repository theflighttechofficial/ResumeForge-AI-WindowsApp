// Stops `npm run dist:msix` while desktop/electron-builder.yml still has the placeholder
// Store identity. The real values come from Partner Center -> Product management -> Product identity.
// RF_MSIX_ALLOW_PLACEHOLDER=1 builds anyway (local experiments only; the Store rejects such a package).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const yml = readFileSync(path.join(here, '..', 'electron-builder.yml'), 'utf8');
const left = [...yml.matchAll(/^\s*(\w+):.*REPLACE-WITH-/gm)].map((m) => m[1]);
if (left.length && process.env.RF_MSIX_ALLOW_PLACEHOLDER !== '1') {
  console.error(`desktop/electron-builder.yml: set appx.${left.join(', appx.')} to the values from Partner Center (see docs/DESKTOP.md → Microsoft Store).`);
  process.exit(1);
}
if (left.length) console.warn('Building with placeholder Store identity (RF_MSIX_ALLOW_PLACEHOLDER=1) — not for submission.');
