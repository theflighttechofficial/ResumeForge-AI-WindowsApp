import { dataPaths, env } from '../config/env';
import { LocalDatabase } from '../db/database';
import { AppError } from '../lib/errors';
import { SqliteRepository } from '../repositories/sqliteRepository';
import { accountPaths, accountsEnabled, setAccountSwitchHook } from './accounts';

let db: LocalDatabase | null = null;
let repo: SqliteRepository | null = null;

async function open(p: { root: string; db: string; resumes: string; exports: string }, inMemory = false) {
  closeStorage();
  db = await LocalDatabase.open(inMemory ? null : p.db);
  repo = new SqliteRepository(db, { root: p.root, resumes: p.resumes, exports: p.exports });
  return repo;
}

/**
 * Opens storage. With local accounts (desktop edition) nothing is opened until a
 * user signs in — each account has its own database under accounts/<id>/. Otherwise
 * (web edition, tests) the single database under the data directory is opened.
 */
export async function initStorage(opts: { inMemory?: boolean } = {}): Promise<SqliteRepository | null> {
  if (accountsEnabled() && !opts.inMemory) {
    closeStorage();
    setAccountSwitchHook(async (id) => {
      if (id) await open(accountPaths(id));
      else closeStorage();
    });
    return null;
  }
  return open(dataPaths(env()), opts.inMemory);
}

export function storageOpen(): boolean {
  return repo !== null;
}

export function getRepo(): SqliteRepository {
  if (!repo) throw new AppError(401, 'signed_out', 'Please sign in to continue.');
  return repo;
}

export function getDatabase(): LocalDatabase {
  if (!db) throw new AppError(401, 'signed_out', 'Please sign in to continue.');
  return db;
}

export function closeStorage() {
  db?.close();
  db = null;
  repo = null;
}
