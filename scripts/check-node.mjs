// Fails fast with a clear message when Node.js is too old for Vite 7 / the API server.
const [major, minor] = process.versions.node.split('.').map(Number);
const ok = (major === 20 && minor >= 19) || (major === 22 && minor >= 12) || major > 22;
if (!ok) {
  console.error(`\nResumeForge AI needs Node.js 20.19+ or 22.12+ (you have ${process.versions.node}).`);
  console.error('Install the current LTS from https://nodejs.org, then run "npm install" and "npm run dev" again.\n');
  process.exit(1);
}
