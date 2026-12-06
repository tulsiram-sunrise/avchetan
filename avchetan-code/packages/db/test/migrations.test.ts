import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pgMigrations } from '../src/migrations/pg.generated';
import { type Migration, runMigrations } from '../src/migrations/runner';
import { sqliteMigrations } from '../src/migrations/sqlite.generated';
import { createTestPglite, createTestSqlite } from './drivers';
import { namesWithScope } from './spec-helpers';

const now = () => '2026-10-26T10:00:00.000Z';

/** The client-only search index (ADR-0029): its id map, the FTS5 table and FTS5's own tables. */
const SEARCH_INDEX_TABLES = [
  'search_rows',
  'search_index',
  'search_index_config',
  'search_index_content',
  'search_index_data',
  'search_index_docsize',
  'search_index_idx',
];

describe('bundled migrations', () => {
  it.each([
    ['sqlite', sqliteMigrations],
    ['pg', pgMigrations],
  ] as const)('%s bundle matches drizzle-kit output (run `pnpm db:generate`)', (dir, bundled) => {
    const migrationsDir = join(import.meta.dirname, '..', 'migrations', dir);
    const journal = JSON.parse(
      readFileSync(join(migrationsDir, 'meta', '_journal.json'), 'utf8'),
    ) as { entries: { tag: string }[] };
    expect(bundled.map((m) => m.tag)).toEqual(journal.entries.map((e) => e.tag));
  });
});

describe('SQLite migrations', () => {
  it('create every client table from empty and are idempotent', async () => {
    const { raw, driver } = createTestSqlite();
    const first = await runMigrations(driver, sqliteMigrations, { now });
    expect(first.applied).toEqual(sqliteMigrations.map((m) => m.tag));

    const tables = raw
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
      .all()
      .map((row) => String(row.name));
    expect(tables).toEqual(
      [...namesWithScope('synced', 'local'), 'avchetan_migrations', ...SEARCH_INDEX_TABLES].sort(),
    );

    const second = await runMigrations(driver, sqliteMigrations, { now });
    expect(second).toEqual({ applied: [], alreadyApplied: sqliteMigrations.length });
  });

  it('applies column defaults', async () => {
    const { raw, driver } = createTestSqlite();
    await runMigrations(driver, sqliteMigrations, { now });
    raw.exec(`INSERT INTO raw_logs (id, created_at, updated_at, updated_by_device, content,
      captured_at, captured_tz, source, status, origin_device_id)
      VALUES ('00000000-0000-7000-8000-000000000001', '${now()}', '${now()}', 'dev-1', 'Ran 5k',
      '${now()}', 'Asia/Kolkata', 'desktop_text', 'pending_llm', 'dev-1')`);
    const row = raw.prepare('SELECT context, privacy, processing_attempts FROM raw_logs').get();
    expect(row).toEqual({ context: '{}', privacy: 'normal', processing_attempts: 0 });
  });

  it('refuses a database migrated by a newer app version', async () => {
    const { driver } = createTestSqlite();
    const newer: Migration[] = [...sqliteMigrations, { tag: '9999_future', statements: [] }];
    await runMigrations(driver, newer, { now });
    await expect(runMigrations(driver, sqliteMigrations, { now })).rejects.toMatchObject({
      code: 'db_newer_than_app',
    });
  });

  it('rolls back a failing migration', async () => {
    const { raw, driver } = createTestSqlite();
    const broken: Migration[] = [
      { tag: '0000_ok_then_fail', statements: ['CREATE TABLE t1 (x text)', 'NOT VALID SQL'] },
    ];
    await expect(runMigrations(driver, broken, { now })).rejects.toMatchObject({
      code: 'migration_failed',
    });
    const t1 = raw.prepare("SELECT name FROM sqlite_master WHERE name = 't1'").all();
    expect(t1).toEqual([]);
  });

  it('moves on when another window applied a migration meanwhile', async () => {
    // Two windows open a new database at once (every window reloads after Start fresh): both
    // read "nothing applied", and the second one's statements fail once the first has committed.
    const { raw, driver } = createTestSqlite();
    const [first, ...rest] = sqliteMigrations;
    if (!first) throw new Error('no migrations');
    let raced = false;
    const racing: typeof driver = {
      all: driver.all,
      async run(statement) {
        if (statement === 'BEGIN' && !raced) {
          raced = true;
          // The other window wins the first migration while this one waited.
          await runMigrations(driver, [first], { now });
        }
        await driver.run(statement);
      },
    };

    const result = await runMigrations(racing, sqliteMigrations, { now });

    expect(result.applied).toEqual(rest.map((m) => m.tag));
    expect(raw.prepare('SELECT count(*) AS n FROM avchetan_migrations').get()).toEqual({
      n: sqliteMigrations.length,
    });
  });
});

// Booting PGlite can take over 30 s while every package's tests run at once on a Windows PC.
describe('Postgres (PGlite) migrations', { timeout: 60_000 }, () => {
  it('create every server table and assign server_seq in order', async () => {
    const { pg, driver } = await createTestPglite();
    await runMigrations(driver, pgMigrations, { now });

    const tables = (
      await pg.query<{ tablename: string }>(
        "SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename",
      )
    ).rows.map((r) => r.tablename);
    expect(tables).toEqual([...namesWithScope('synced', 'server'), 'avchetan_migrations'].sort());

    const insert = (id: string) =>
      pg.query<{ server_seq: string }>(
        `INSERT INTO tags (id, created_at, updated_at, updated_by_device, name, path)
         VALUES ($1, now(), now(), 'dev-1', 'running', 'running') RETURNING server_seq`,
        [id],
      );
    const a = await insert('00000000-0000-7000-8000-000000000001');
    const b = await insert('00000000-0000-7000-8000-000000000002');
    expect(Number(b.rows[0]?.server_seq)).toBeGreaterThan(Number(a.rows[0]?.server_seq));

    expect((await runMigrations(driver, pgMigrations, { now })).applied).toEqual([]);
    await pg.close();
  });

  it('stores an enum value from a newer app on synced tables (ADR-0032)', async () => {
    const { pg, driver } = await createTestPglite();
    await runMigrations(driver, pgMigrations, { now });
    await pg.query(
      `INSERT INTO raw_logs (id, created_at, updated_at, updated_by_device, content, captured_at,
       captured_tz, source, status, origin_device_id)
       VALUES ('00000000-0000-7000-8000-000000000001', now(), now(), 'dev-1', 'x', now(),
       'UTC', 'mobile_clipboard', 'waiting_for_hub', 'dev-1')`,
    );
    const { rows } = await pg.query<{ source: string }>('SELECT source FROM raw_logs');
    expect(rows).toEqual([{ source: 'mobile_clipboard' }]);
    await pg.close();
  });

  it('keeps enum CHECK constraints on server-only tables', async () => {
    const { pg, driver } = await createTestPglite();
    await runMigrations(driver, pgMigrations, { now });
    await expect(
      pg.query(
        `INSERT INTO devices (id, name, platform, extraction_mode, created_at, last_pull_cursor)
         VALUES ('00000000-0000-7000-8000-000000000001', 'x', 'toaster', 'self', now(), 0)`,
      ),
    ).rejects.toThrow(/devices_platform_check/);
    await pg.close();
  });

  it('turn on row level security, so only the owner sees rows (e.g. not a Supabase Data API)', async () => {
    const { pg, driver } = await createTestPglite();
    await runMigrations(driver, pgMigrations, { now });

    const open = await pg.query<{ relname: string }>(
      `SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`,
    );
    expect(open.rows).toEqual([]);

    await pg.query(
      `INSERT INTO tags (id, created_at, updated_at, updated_by_device, name, path)
       VALUES ('00000000-0000-7000-8000-000000000001', now(), now(), 'dev-1', 'running', 'running')`,
    );
    await pg.exec(`CREATE ROLE outsider; GRANT SELECT ON ALL TABLES IN SCHEMA public TO outsider`);
    await pg.exec('SET ROLE outsider');
    expect((await pg.query('SELECT id FROM tags')).rows).toEqual([]);
    await pg.exec('RESET ROLE');
    expect((await pg.query('SELECT id FROM tags')).rows).toHaveLength(1);
    await pg.close();
  });
});
