# Database Conventions

Applies to `packages/db` and anything that reads/writes data. Full table definitions: [architecture/data-model.md](../architecture/data-model.md).

## Schema definition

- Drizzle schemas for both dialects ([ADR-0007](../decisions/0007-drizzle-dual-dialect-schema.md)):
  ```
  packages/db/src/schema/
    spec.ts           dialect-neutral spec per table (scope, names, logical types, nullability, enums)
    enums.ts          enum value arrays (single source for Zod + Drizzle)
    sqlite/tables.ts  sqliteTable definitions (synced + client-local)
    pg/tables.ts      pgTable definitions (synced + server-only; adds server_seq, created_on_server_at)
  ```
- Entry points: `@avchetan/db` (spec, enums, migration runner), `@avchetan/db/sqlite` (client schema + migrations), `@avchetan/db/pg` (server schema + migrations).
- **Parity test** (`schema-parity.test.ts`) compares both dialects against `spec.ts`: same tables per scope, columns, logical types, nullability, enum values; no UNIQUE constraints on synced tables; `server_seq` indexed. CI fails on drift.
- Every synced table spreads the dialect's `syncColumns()` helper (id, created_at, updated_at, updated_by_device, deleted_at).
- **No UNIQUE constraints on synced tables** besides the primary key. Sync must always accept an LWW-valid row; natural keys (slug, path, name) are kept unique by repositories, and derived IDs make concurrent creations converge.
- Logical types mapping:

| Logical | SQLite | Postgres |
|---|---|---|
| uuid | `text` | `uuid` |
| instant (UTC) | `text` ISO-8601 ms | `timestamptz(3)` (wire: ISO string) |
| local date | `text` `YYYY-MM-DD` | `date` (wire: string) |
| bool | `integer` mode boolean | `boolean` |
| json | `text` mode json | `jsonb` |
| enum | `text` + `enum` option | `text` (not pg enums — easier migrations); a CHECK constraint only on server-only tables. Synced enum columns have none, so a hub passes on a newer app's value ([ADR-0032](../decisions/0032-sync-tolerates-unknown-values.md)) |
| int / real | `integer` / `real` | `integer` / `double precision` |

## Migrations

- `pnpm db:generate` (in `avchetan-code/`) runs `drizzle-kit generate` for both dialects into `packages/db/migrations/{sqlite,pg}` and then `scripts/bundle-migrations.ts`, which embeds the SQL into `src/migrations/{sqlite,pg}.generated.ts` (so every runtime can migrate without file access). Commit both. A test fails if the bundle is out of date. Never edit a migration after it has run anywhere; add a new one.
- `runMigrations(driver, migrations, { now })` from `@avchetan/db` applies pending migrations, each in a transaction, tracked in `avchetan_migrations`. It refuses to run if the database was migrated by a newer app version (`db_newer_than_app`). Each app provides a tiny `MigrationDriver` (`run`, `all`) for its SQL driver.
- Clients run migrations at startup before any query. Server runs at boot.
- **Additive changes only** for synced tables (new tables, new nullable/defaulted columns). Destructive changes need an ADR with a multi-step plan (old clients may still push old shapes).
- Data backfills, when one is needed, are idempotent code, versioned in `sync_state`. None exists yet: so far a pull of everything after an update (`sync_state.pulled_columns`, [sync protocol](../architecture/sync-protocol.md#schema-evolution)) has covered new columns.

## Writing data

- Clients open the database with `openClientStore({ executor })` from `@avchetan/db/sqlite`: it migrates, loads/creates the device ID, restores the monotonic clock, seeds default categories and returns `{ db, deviceId, clock, write, repos, queries, sync }`.
- **Transactions:** `store.write(async (tx) => …)`. Write transactions are **queued and run one at a time** (our own `BEGIN IMMEDIATE`/`COMMIT` over the executor; Drizzle's driver-specific transactions are not used), and each also persists the clock high-water mark. Never call `write` from inside a `write` callback (it would wait on itself). Reads use `store.db` directly.
- **All writes to synced tables go through repositories** (`packages/db/src/client/repos/*`, built on `client/synced.ts`). Repository methods take the `tx`, so a caller can combine several writes atomically. A repository write:
  1. sets `updated_at = clock.now()`, `updated_by_device = deviceId` (and `id`, `created_at` on insert),
  2. writes the row,
  3. upserts `sync_outbox(table_name, record_id)` (repeated edits coalesce into one pointer),
  4. all inside the caller's `write` transaction.
- Delete = `repos.x.softDelete(tx, id)` (sets `deleted_at`; also an update for sync). Cascades are explicit: soft-deleting a raw log soft-deletes its activities, tasks, and every tag link and mention pointing at any of them. Rows are never removed, except screen time deleted more than 30 days ago ([ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)).
- Pull application uses `store.sync.applyRemote(changes)` (LWW, **no** outbox; a winning remote row drops the local outbox pointer) — the only code allowed to write synced tables without enqueueing.
- Outbox acknowledgement (`store.sync.ackOutbox`) removes a pointer only if its `enqueued_at` is unchanged, so edits made during an in-flight push are not lost.
- No raw SQL in apps. Raw SQL inside `packages/db` is fine for things Drizzle can't express (FTS, vector ops, `ON CONFLICT … WHERE`), always parameterized.

## Reading data

- Every read query filters `deleted_at IS NULL` — use the `live(table)` helper so it's never forgotten.
- Follow `tags.merged_into_id` when resolving tags.
- Query helpers live in `packages/db/src/client/queries.ts` (`store.queries`) and are shared by UI and analysis tools.
- Tests that need a real client database use `openTestStore()` from `@avchetan/db/testing` (in-memory `node:sqlite`).
- Pagination by keyset (`captured_at`, `id`), never `OFFSET` on large tables.

## SQLite specifics

- `PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=OFF` (logical FKs, [ADR-0011](../decisions/0011-logical-foreign-keys.md)); `busy_timeout=5000`; `cache_size` of 32 MB per desktop connection and 16 MB on the phone. The 2 MB default missed on almost every lookup with years of entries: the People page's mention join on 50,000 entries took 110 ms instead of 28 (2026-11-13).
- JSON columns queried with `json_extract` only via helpers in `queries/`.
- Keep transactions short; never hold one across an `await` on the network.

## Postgres specifics

- Global sequence `sync_seq` for `server_seq`. Index `(server_seq)` on every synced table.
- `pgvector` extension; `log_embeddings` with HNSW (`vector_cosine_ops`).
- Server writes to synced tables only inside `withSyncWrite`.
