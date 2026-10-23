/* Minimal structured logger. Never logs resume content, job descriptions or tokens. */
import { appendFileSync, mkdirSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';

type Level = 'debug' | 'info' | 'warn' | 'error';
const order: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };
const min: Level = (process.env.LOG_LEVEL as Level) || (process.env.NODE_ENV === 'test' ? 'warn' : 'info');
const MAX_BYTES = 5 * 1024 * 1024;

let logFile: string | null = null;

/** Also write log lines to <dir>/resumeforge.log (rotated at 5 MB, one previous file kept). */
export function setLogDirectory(dir: string | null) {
  if (!dir) { logFile = null; return; }
  mkdirSync(dir, { recursive: true });
  logFile = path.join(dir, 'resumeforge.log');
}

function toFile(line: string) {
  if (!logFile) return;
  try {
    try {
      if (statSync(logFile).size > MAX_BYTES) {
        rmSync(`${logFile}.1`, { force: true });
        renameSync(logFile, `${logFile}.1`);
      }
    } catch { /* file does not exist yet */ }
    appendFileSync(logFile, `${line}\n`);
  } catch { /* logging must never crash the app */ }
}

function log(level: Level, msg: string, meta?: Record<string, unknown>) {
  if (order[level] < order[min]) return;
  const line = JSON.stringify({ t: new Date().toISOString(), level, msg, ...meta });
  toFile(line);
  if (level === 'error' || level === 'warn') console.error(line);
  else console.log(line);
}

export const logger = {
  debug: (m: string, meta?: Record<string, unknown>) => log('debug', m, meta),
  info: (m: string, meta?: Record<string, unknown>) => log('info', m, meta),
  warn: (m: string, meta?: Record<string, unknown>) => log('warn', m, meta),
  error: (m: string, meta?: Record<string, unknown>) => log('error', m, meta),
};
