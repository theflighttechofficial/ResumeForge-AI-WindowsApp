/**
 * Server entry.
 *  - Development (default): local core on http://127.0.0.1:8787 for the Vite dev server.
 *  - Web edition (RF_EDITION=web): the self-hosted website — serves the built UI and the API
 *    on PORT (default 8080), protected by RF_ACCESS_CODE, AI via Gemini.
 * The desktop app starts the same core from Electron instead.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startCore } from './core/start';
import { logger } from './lib/logger';

const web = process.env.RF_EDITION === 'web';
const here = path.dirname(fileURLToPath(import.meta.url));

const core = await startCore(
  web
    ? {
        port: Number(process.env.PORT || 8080),
        host: process.env.HOST || '0.0.0.0',
        shell: 'web',
        edition: 'web',
        nodeEnv: 'production',
        staticDir: process.env.RF_STATIC_DIR || path.resolve(here, '..', '..', 'client', 'dist'),
      }
    : { port: Number(process.env.PORT || 8787), shell: 'dev' },
);
logger.info(web ? 'ResumeForge web edition ready' : 'Development API ready', { url: core.url });

async function shutdown(signal: string) {
  logger.info('shutting down', { signal });
  await core.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
