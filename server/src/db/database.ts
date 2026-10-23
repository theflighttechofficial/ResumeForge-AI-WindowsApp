import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import initSqlJs, { type Database, type SqlJsStatic, type SqlValue } from 'sql.js';
import { logger } from '../lib/logger';
import { MIGRATIONS } from './schema';

type Params = SqlValue[] | Record<string, SqlValue>;

let sqlPromise: Promise<SqlJsStatic> | null = null;
function loadSql(): Promise<SqlJsStatic> {
  if (!sqlPromise) {
    // sql.js is SQLite compiled to WebAssembly: no native module to rebuild for Electron.
    const require = createRequire(import.meta.url);
    const wasmPath = require.resolve('sql.js/dist/sql-wasm.wasm');
    sqlPromise = initSqlJs({ wasmBinary: readFileSync(wasmPath) as unknown as ArrayBuffer });
  }
  return sqlPromise;
}

/**
 * Embedded SQLite database stored in a single file under the user's AppData.
 *
 * Writes are applied in memory immediately and flushed to disk shortly after
 * (debounced), always via write-to-temp + rename so a crash can never leave a
 * half-written database. The previous file is kept as `.bak`.
 */
export class LocalDatabase {
  private timer: NodeJS.Timeout | null = null;
  private dirty = false;
  private closed = false;

  private constructor(private readonly db: Database, readonly file: string | null, private readonly flushDelayMs: number) {
    this.db.run('PRAGMA foreign_keys = ON');
  }

  /** Opens (or creates) the database file; `null` = in-memory (tests). */
  static async open(file: string | null, opts: { flushDelayMs?: number } = {}): Promise<LocalDatabase> {
    const SQL = await loadSql();
    let db: Database;
    if (file && existsSync(file)) {
      try {
        db = new SQL.Database(readFileSync(file));
        db.exec('SELECT count(*) FROM sqlite_master');
      } catch (err) {
        // Corrupted file: keep it for inspection, try the backup, else start fresh.
        logger.error('database file unreadable', { err: String((err as Error).message) });
        const broken = `${file}.corrupt-${Date.now()}`;
        renameSync(file, broken);
        db = existsSync(`${file}.bak`) ? new SQL.Database(readFileSync(`${file}.bak`)) : new SQL.Database();
      }
    } else {
      if (file) mkdirSync(path.dirname(file), { recursive: true });
      db = new SQL.Database();
    }
    const ldb = new LocalDatabase(db, file, opts.flushDelayMs ?? 120);
    ldb.migrate();
    return ldb;
  }

  private migrate() {
    this.db.run('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
    const row = this.get<{ value: string }>("SELECT value FROM meta WHERE key = 'schema_version'");
    let version = row ? Number(row.value) : 0;
    for (const m of MIGRATIONS) {
      if (m.version <= version) continue;
      this.transaction(() => {
        this.db.exec(m.sql);
        this.run("INSERT INTO meta(key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", [String(m.version)]);
      });
      version = m.version;
      logger.info('database migrated', { version });
    }
    this.flushSync();
  }

  run(sql: string, params: Params = []): void {
    this.db.run(sql, params);
    this.markDirty();
  }

  all<T = Record<string, SqlValue>>(sql: string, params: Params = []): T[] {
    const st = this.db.prepare(sql);
    try {
      st.bind(params);
      const out: T[] = [];
      while (st.step()) out.push(st.getAsObject() as T);
      return out;
    } finally {
      st.free();
    }
  }

  get<T = Record<string, SqlValue>>(sql: string, params: Params = []): T | undefined {
    return this.all<T>(sql, params)[0];
  }

  /** Runs fn atomically; any throw rolls everything back. */
  transaction<T>(fn: () => T): T {
    this.db.run('BEGIN');
    try {
      const out = fn();
      this.db.run('COMMIT');
      this.markDirty();
      return out;
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    }
  }

  private markDirty() {
    this.dirty = true;
    if (!this.file || this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flushSync(), this.flushDelayMs);
    this.timer.unref?.();
  }

  /** Writes the database to disk now (atomic). */
  flushSync(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (!this.file || !this.dirty) { this.dirty = false; return; }
    const bytes = this.db.export();
    this.db.run('PRAGMA foreign_keys = ON'); // export() resets connection pragmas
    const tmp = `${this.file}.tmp`;
    writeFileSync(tmp, bytes, { mode: 0o600 });
    if (existsSync(this.file)) {
      try { rmSync(`${this.file}.bak`, { force: true }); renameSync(this.file, `${this.file}.bak`); } catch { /* best effort */ }
    }
    renameSync(tmp, this.file);
    this.dirty = false;
  }

  close(): void {
    if (this.closed) return;
    this.flushSync();
    this.closed = true;
    this.db.close();
  }

  /** Exact size of the stored data in bytes (Privacy Center). */
  sizeBytes(): number {
    const n = this.db.export().byteLength;
    this.db.run('PRAGMA foreign_keys = ON');
    return n;
  }
}
