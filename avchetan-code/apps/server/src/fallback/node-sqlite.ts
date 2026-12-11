import { DatabaseSync } from 'node:sqlite';
import type { SqliteExecutor } from '@avchetan/db/sqlite';

/** A database for the server device's copy, and a way to close it. */
export type DeviceDatabase = { executor: SqliteExecutor; close: () => void };

function executorOf(raw: DatabaseSync): SqliteExecutor {
  return {
    async run(query, params) {
      raw.prepare(query).run(...(params as never[]));
    },
    async values(query, params) {
      const statement = raw.prepare(query);
      statement.setReturnArrays(true);
      return statement.all(...(params as never[])) as unknown as unknown[][];
    },
  };
}

/** The copy in memory, pulled again on every start (hosts whose disk doesn't last). */
export function createMemorySqliteExecutor(): SqliteExecutor {
  return executorOf(new DatabaseSync(':memory:'));
}

/**
 * The copy in a file (v0.7.0, ADR-0021), kept across starts with its sync cursor. Throws when
 * the file can't be opened or fails SQLite's quick check, so the caller can set it aside.
 */
export function openFileSqlite(path: string): DeviceDatabase {
  const raw = new DatabaseSync(path);
  try {
    const check = raw.prepare('PRAGMA quick_check').get() as Record<string, unknown> | undefined;
    const result = check ? Object.values(check)[0] : undefined;
    if (result !== 'ok') throw new Error('quick_check failed');
    raw.exec('PRAGMA journal_mode = WAL');
    // A crash may lose the last moments, which the next pull brings back; it can't corrupt.
    raw.exec('PRAGMA synchronous = NORMAL');
    raw.exec('PRAGMA busy_timeout = 5000');
  } catch (error) {
    raw.close();
    throw error;
  }
  return { executor: executorOf(raw), close: () => raw.close() };
}
