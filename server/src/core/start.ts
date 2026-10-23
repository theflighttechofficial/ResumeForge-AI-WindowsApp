import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { ai, initAI } from '../ai/aiService';
import { configure, dataPaths, type CoreConfig } from '../config/env';
import { createApp, type AppOptions } from '../app';
import { logger, setLogDirectory } from '../lib/logger';
import { closeStorage, getRepo, initStorage } from './storage';
import { setAccountSwitchHook, signOut } from './accounts';

export interface StartOptions extends Partial<CoreConfig>, AppOptions {
  /** 0 = pick a free port (desktop); fixed port for development */
  port?: number;
  /** interface to listen on: 127.0.0.1 for the desktop app; 0.0.0.0 for the web edition */
  host?: string;
}

export interface RunningCore {
  port: number;
  url: string;
  close(): Promise<void>;
}

/**
 * Boots the local backend: SQLite storage under the data directory, the local
 * AI service (Ollama on this computer only) and the HTTP API bound to 127.0.0.1.
 */
export async function startCore(opts: StartOptions = {}): Promise<RunningCore> {
  const { port = 0, host, staticDir, bridgeScript, ...cfg } = opts;
  const c = configure(cfg);
  if (c.edition === 'web' && (!c.accessCode || c.accessCode.length < 8)) {
    throw new Error('The web edition needs RF_ACCESS_CODE (at least 8 characters) so only you can open the site.');
  }
  // the desktop core is only ever reachable from this computer
  const bindHost = c.edition === 'web' ? (host ?? '0.0.0.0') : '127.0.0.1';
  const paths = dataPaths(c);
  setLogDirectory(c.nodeEnv === 'test' ? null : paths.logs);
  await initStorage();
  initAI(() => getRepo());
  setAccountSwitchHook(() => ai().resetForAccount(), 'ai');
  void ai().refresh(true).catch(() => undefined);
  const app = createApp({ staticDir, bridgeScript });
  const server: Server = await new Promise((resolve, reject) => {
    const s = app.listen(port, bindHost, () => resolve(s));
    s.on('error', reject);
  });
  const actual = (server.address() as AddressInfo).port;
  logger.info('ResumeForge core started', { port: actual, shell: c.shell, version: c.appVersion });
  return {
    port: actual,
    url: `http://${bindHost === '0.0.0.0' ? '127.0.0.1' : bindHost}:${actual}`,
    close: () =>
      new Promise<void>((resolve) => {
        ai().cancelPull();
        server.close(() => {
          void signOut();
          closeStorage();
          resolve();
        });
        server.closeAllConnections?.();
      }),
  };
}
