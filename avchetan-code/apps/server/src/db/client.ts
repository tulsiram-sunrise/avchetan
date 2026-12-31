import { type MigrationDriver, pgMigrations, runMigrations } from '@avchetan/db/pg';
import { createLogger } from '@avchetan/shared';
import type { PGlite } from '@electric-sql/pglite';
import { drizzle as drizzleNodePg } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite';
import pg from 'pg';
import { createPglite } from './pglite';

const log = createLogger('db');

export type ServerDb = PgDatabase<PgQueryResultHKT>;

export type ServerDatabase = {
  db: ServerDb;
  migrate: (now: () => string) => Promise<void>;
  close: () => Promise<void>;
  /** PGlite only: the data folder as a gzipped tarball, for snapshots. */
  dump?: () => Promise<Blob>;
};

/** Embedded Postgres, with its own client for what only it can do. */
export type PgliteDatabase = ServerDatabase & { client: PGlite; dump: () => Promise<Blob> };

export function pgliteDatabase(client: PGlite): PgliteDatabase {
  const driver: MigrationDriver = {
    async run(statement) {
      await client.exec(statement);
    },
    async all(query) {
      return (await client.query<Record<string, unknown>>(query)).rows;
    },
  };
  return {
    client,
    db: drizzlePglite(client) as unknown as ServerDb,
    migrate: async (now) => {
      await runMigrations(driver, pgMigrations, { now });
    },
    close: () => client.close(),
    dump: () => client.dumpDataDir('gzip'),
  };
}

/** Embedded Postgres in a readable folder, or in memory when no folder is given (tests). */
export async function openPglite(dataDir?: string): Promise<PgliteDatabase> {
  return pgliteDatabase(await createPglite(dataDir ? { folder: dataDir } : null));
}

export async function openPostgres(url: string): Promise<ServerDatabase> {
  const pool = new pg.Pool({ connectionString: url });
  // An idle connection the database closes (a restart, an idle timeout) is reported here, and
  // with no listener Node would exit. The pool opens a new connection for the next query.
  pool.on('error', (error) => {
    log.warn('idle database connection closed', { code: 'code' in error ? error.code : 'unknown' });
  });
  return {
    db: drizzleNodePg(pool) as unknown as ServerDb,
    migrate: async (now) => {
      // One connection, because the runner's BEGIN and COMMIT must share it.
      const client = await pool.connect();
      try {
        const driver: MigrationDriver = {
          async run(statement) {
            await client.query(statement);
          },
          async all(query) {
            return (await client.query<Record<string, unknown>>(query)).rows;
          },
        };
        await runMigrations(driver, pgMigrations, { now });
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}
