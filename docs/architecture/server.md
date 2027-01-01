# Server (`apps/server`)

Small Hono app on Node. Roles: sync hub, semantic search, hub-side Ask, fallback workers. Single user, single process. It runs in two deployment modes ([deployment-modes.md](deployment-modes.md)): on the user's own PC as a **Home Hub** (embedded PGlite, local Ollama, zero cost) or in the **Cloud** (Postgres + pgvector; hosting choice deferred, [ADR-0014](../decisions/0014-portable-server-hosting-deferred.md)).

## Stack

Hono (`@hono/node-server`), Drizzle (`node-postgres` or `pglite` driver, same `pg` schema), Zod, `@avchetan/core` (extraction, analysis, embeddings, brief), `@avchetan/sync/protocol`, `createLogger` from `@avchetan/shared`. Database: Postgres ≥ 16 with `pgvector` (`DB_DRIVER=postgres`) **or** PGlite with the `vector` extension (`DB_DRIVER=pglite`). Code must use only features both support.

## Endpoints (all under `/v2`; every route but health is a sealed `POST`, [protocol 2](sync-protocol.md#protocol-2-v060))

| Method & path | Purpose |
|---|---|
| `GET /v2/health?challenge=` | Liveness + DB check + version + `serverId` (stable identity for pairing / multi-URL) + `hubPublicKey`, and a `proof` that the hub holds its key; open |
| `POST /v2/pair` | Sealed with the key the device claims: `{ credential: code \| setup secret, name, platform, … }` → keeps the device's public key ([device keys](#auth)) |
| `POST /v2/pairing-codes` | A one-time pairing code for the QR, 10 minutes; only for a PC that paired with its own key |
| `POST /v2/recovery-recipient` | `{ recipient }`: sets the recovery key's public half if none is set; answers the hub's ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)) |
| `POST /v2/recovery-key/devices` | From a paired PC about to make a new recovery key: every paired device not removed (the PC too, not the server's own) with its public key. A phone gets 403 `recovery_key_not_allowed` ([ADR-0037](../decisions/0037-making-a-new-recovery-key.md)) |
| `POST /v2/recovery-key` | `{ recipient, copies: [{ deviceId, copy }] }` from a paired PC: in one transaction replaces `recovery_recipient`, replaces every copy and deletes unused pairing codes. 409 `recovery_key_devices_changed` unless there is exactly one copy per device the list above gives now |
| `POST /v2/recovery-key/copy` | `{ recipient, copy }`: the hub's key and this device's sealed copy of it, or `copy: null` |
| `POST /v2/recovery-key/copy/taken` | `{ recipient }`: the device kept that key, so its copy is deleted |
| `POST /v2/devices/remove` | `{ deviceId }` from a PC paired with its own key: sets the device's `removed_at` ([security spec §5](../product/security-v0.6.0.md#5-the-devices-list)). Never the PC asking or the server's own device (409 `device_not_removable`); a phone gets 403 `device_remove_not_allowed`. The key is kept, so the removed device's next request still opens and gets a **sealed** 401 `device_removed` (nobody else learns it was removed); pairing again clears `removed_at`. A removed device no longer counts toward the device limit |
| `POST /v2/devices/register` | `{ deviceId, name, platform, extractionMode, timeZone?, briefTime? }` → upsert device (`extractionMode`: `self` \| `delegate`; `timeZone` and `briefTime` tell the brief fallback when a day ends, Phase 6) |
| `POST /v2/brief` | `{ date, timeZone }`: makes that day's [daily brief](../product/daily-brief.md) on the server device unless it exists, then the device syncs it back. 503 `brief_unavailable` without `ANALYSIS_PROVIDER`. Used by devices with `analysis.mode = hub` (Phase 6) |
| `POST /v2/sync/push` | See [sync-protocol](sync-protocol.md#push--post-v2syncpush) |
| `POST /v2/sync/pull` | See [sync-protocol](sync-protocol.md#pull--post-v2syncpull-with--cursor-n-limit-500-) |
| `POST /v2/search` | Semantic search ([retrieval](retrieval.md#search-api)) |
| `POST /v2/ask` | `{ question, timeZone }`: runs the apps' Ask on the server device's copy with the hub's model ([ADR-0022](../decisions/0022-hub-answers-on-its-device.md)); streams `text`, then `done` with cited raw log IDs, or `error` (text/event-stream). 503 `ask_unavailable` without `ANALYSIS_PROVIDER`. Used by devices with `analysis.mode = hub` |
| `POST /v2/command` | `{ input, examples }`: reads what the user typed after `/` as one of the app's commands with the hub's answers model and returns `{ command, text }` (`command` null for none; the device checks it against its own list). Gets only the typed words and the device's earlier confirmed readings, never entries. 503 `command_unavailable` without `ANALYSIS_PROVIDER`; an older hub answers 404, which devices show as `hub_outdated`. Used by desktops with `analysis.mode = hub` |
| `POST /v2/teach` | `{ input }` (up to 500 characters): turns a wish into a [recipe](../product/teach-avchetan.md#3-teaching-pc) with the hub's answers model and returns it for the device to check; the hub saves nothing. Gets only the typed words: the device matches category, project and page names itself. 503 `teach_needs_model` without `ANALYSIS_PROVIDER`; an older hub answers 404 (`hub_outdated`). Used by desktops with `analysis.mode = hub` |
| `POST /v2/plan` | `{ input, today }` (up to 500 characters, and the device's date): reads what was typed for a [day plan](../product/day-planner.md#5-what-the-ai-sees) with the hub's answers model and returns it for the device to check; the hub saves nothing. Gets only the typed words: the device matches tasks and routines itself. 503 `plan_needs_model` without `ANALYSIS_PROVIDER`; an older hub answers 404 (`hub_outdated`). Used by desktops with `analysis.mode = hub` |
| `POST /v2/pairing` | `{ serverId, urls, recoveryRecipient, dataEpoch }` for the pairing QR code, the recovery key, and to confirm a new data epoch ([deployment-modes](deployment-modes.md#pairing-no-typing-of-tokens)) |
| `POST /v2/status` | For the settings screen: `serverId`, version, profile, server time, each device not removed with its last-seen time, when it paired (`createdAt`) and whether it has a key (`paired`), and raw logs still waiting for extraction or failed. A server whose own device organizes also sends `logs.waitingLong` (ordinary entries waiting an hour past the grace period) and `serverDevice` (that device's last sync error and when it last synced), which the Setup check turns into a warning. The fallback queue, embedding backlog and last job runs join with their workers (steps 3–4); clients ignore fields they don't know |

The device, sent-at time and request ID travel in headers bound to the sealed body ([ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)). `/v1` answers `426`. Error format per [conventions/api.md](../conventions/api.md), inside the sealed reply.

## Auth

Since v0.6.0 ([ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)) there is no shared token: the hub has its own X25519 key (`HUB_SECRET_KEY`, or a key file it makes on the first start, never in the database), each device pairs with its own public key (`devices.public_key`) using a one-time 10-minute code from a paired PC (`pairing_codes`, stored hashed; `apps/server/src/device-keys.ts`) or, for a PC only, the setup secret (`SYNC_TOKEN`, compared in constant time; without it the server makes one on the first start and saves it to `SYNC_TOKEN_FILE`, owner-only, never printed, [ADR-0017](../decisions/0017-self-hostable-guided-setup.md)). `HUB_SECRET_KEY` is a key Avchetan made (43 characters) or any value of at least 32 characters, such as Render's *Generate*, which the key is derived from with HKDF-SHA256. Every other request is sealed with the device's key and opened in `sealed.ts`. HTTPS is required for any deployment reachable from the internet (terminate TLS at the host/proxy). Plain HTTP is acceptable only on localhost, inside a Tailscale network, or on a private LAN the user explicitly opted into (Home Hub; see [security](../conventions/security-and-privacy.md#transport)). Limits per device and per network address, body sizes, a device cap and slowed failed sign-ins: see [security](../conventions/security-and-privacy.md#server-hardening).

## Workers (in-process, interval-based, each single-flight)

| Worker | Interval | Work |
|---|---|---|
| `embedder` | 10 s | Drain `server_jobs` kind `embed` in batches |
| server device (`fallback/`) | 60 s, plus a wake after any other device's push | Organize entries devices left waiting, as one more device ([ADR-0021](../decisions/0021-server-organizes-as-a-device.md), [extraction-pipeline §5](extraction-pipeline.md#5-server-fallback)) |
| brief runner (`brief/hub-brief.ts`) | 5 min | On the server device: if past the brief time + `BRIEF_GRACE_MINUTES` (30) in the most recently seen device's time zone, that day has entries and no daily brief exists, make it ([daily brief](../product/daily-brief.md), Phase 6) |
| backups | daily | An age-encrypted backup to `BACKUP_DIR`, the newest 7 kept (`backups/snapshots.ts`, `startServerBackups`; PGlite snapshots or a `pg_dump`) |
| `purge` (`sync/purge-screen-time.ts`) | at start, then daily | Remove screen time deleted more than 30 days ago that every device has pulled past ([ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)) |

Only screen time's tombstones are purged (from v0.10.2), once every device not removed has pulled past them (`devices.last_pull_cursor`); every other table keeps its own. A hub that starts without a model marks its own device removed, so that a device that no longer pulls can't hold the purge back; it comes back with a model. The server device writes through the sync API like any device. All writes to synced tables go through `withSyncWrite` (advisory lock + `server_seq` assignment).

## Configuration (env, Zod-validated at boot; process exits on invalid config)

```
DB_DRIVER=postgres|pglite, DATABASE_URL (postgres) | PGLITE_DATA_DIR (pglite)
SERVER_PROFILE=cloud|hub   (reported in /v2/status; nothing else depends on it)
SYNC_TOKEN (from v0.6.0 the setup secret), SYNC_TOKEN_FILE, HUB_SECRET_KEY (the hub's X25519 key, ADR-0035) | HUB_SECRET_KEY_FILE (made on the first start when HUB_SECRET_KEY is unset, owner-only; /secrets in Docker),
HUB_DATA_KEY (from v0.11.1: the key of the hub's encrypted files, ADR-0045) | HUB_DATA_KEY_FILE (where the hub keeps one it made; outside PGLITE_DATA_DIR; /secrets in Docker). `node server.mjs unlock` puts a lost key back with the recovery key. Neither set: the hub's folder stays readable
PORT=8787, BIND_HOST=0.0.0.0, LOG_LEVEL=info, PAIRING_URLS (comma-separated addresses for the pairing QR, when the server can't see its own)
BACKUPS_ENABLED (default: on with PGlite, off with Postgres), BACKUP_DIR=./pglite-backups  (daily encrypted backups, the newest 7 kept, and who was removed: hub-access-<server ID>.json, ADR-0045). With PGlite, BACKUP_DIR, SERVER_DEVICE_FILE and every key or token file must be outside PGLITE_DATA_DIR. A setting that can't be used stops the start with `server_settings_invalid`, which names it and never logs its value
EXTRACTION_PROVIDER, EXTRACTION_MODEL, ANALYSIS_PROVIDER (hub answers questions), ANALYSIS_MODEL,
EMBEDDING_PROVIDER, EMBEDDING_MODEL   (no EMBEDDING_DIMS: each row records its length; see retrieval.md)
<PROVIDER>_API_KEY …, OLLAMA_BASE_URL (optional)
FALLBACK_EXTRACTION_ENABLED=true, FALLBACK_GRACE_MINUTES=15, EXTRACTION_LEARN_FROM_CORRECTIONS=true, BRIEF_GRACE_MINUTES=30
SHUTDOWN_ON_STDIN_CLOSE=false  (true: stop cleanly when stdin closes; set by the desktop app for its hub, ADR-0024)
RESET_DATA_EPOCH=false  (true: a new data epoch on this start, after data was moved in; ADR-0025)
RESTORE_SNAPSHOT  (a hub snapshot file: restore it into the empty PGLITE_DATA_DIR and exit; how the desktop app restores its hub), RESTORE_RECOVERY_KEYS (the recovery keys that open it, or a hub folder whose own key is lost; passed for that one start, never kept)
SERVER_DEVICE_FILE  (from v0.7.0: where the server's own device keeps its copy, ADR-0021; outside PGLITE_DATA_DIR. Unset: in memory, pulled again at every start. When the hub's data is encrypted: in memory, saved encrypted as <file>.encrypted, ADR-0045. Set by the desktop hub and both Compose files)
```
`.env.example` documents every variable; real `.env` is git-ignored.

## Layout

```
apps/server/src/
  index.ts            boot: env, database, migrations, restore, backups, then start/
  start/              identity.ts (server ID, hub key), models.ts, server-app.ts (app + server device), workers.ts
  env.ts              Zod env schema (the database as one `database` union)
  app.ts              Hono app: request IDs, limits, sealed routes, errors
  sealed.ts           opens and seals every request after pairing (protocol 2)
  auth.ts, device-keys.ts, hub-key.ts, pairing.ts, recovery-key.ts, token-file.ts, rate-limit.ts
  routes/             health, pairing, devices, sync, status, search, ask, brief, command, teach
  sync/               apply-push.ts, read-pull.ts, with-sync-write.ts
  fallback/           server-device.ts, left-waiting.ts, device-copy.ts (its copy: memory, file or encrypted), sealed-copy.ts, node-sqlite.ts
  ask/ brief/ commands/   the hub's answers, daily brief and command reading, on the server device
  embeddings/         embedder.ts (worker), jobs.ts, search.ts
  backups/            snapshots.ts, pg-dump.ts, restore.ts, hub-access.ts
  db/                 client.ts (uses @avchetan/db/pg), startup-hint.ts
  hub-input.ts        commands the desktop sends on stdin (ADR-0024)
```

## Deployment (portable)

- **Home Hub:** desktop-app sidecar (single Node executable + PGlite data dir) or headless `start:hub` / `deploy/home-hub/compose.yml`. When the desktop app runs it as a sidecar, the PC makes a new setup secret each time the hub is turned on, keeps it in the OS keychain (`hub:server:token`) and passes it to the hub as `SYNC_TOKEN`, with the hub's key as `HUB_SECRET_KEY` (`src-tauri/src/commands/hub/program.rs`). See [deployment-modes.md](deployment-modes.md#2-home-hub).
- **Cloud:**
  - Multi-stage `apps/server/Dockerfile`, built from `avchetan-code/`: `pnpm build` bundles the server with esbuild into one `server.mjs`, and the slim Node image holds only that file and PGlite (which loads its WebAssembly from disk). A bundle, not `pnpm deploy`: the workspace lockfile links `drizzle-orm` to `expo-sqlite`, which made a deploy folder 649 MB of Expo and React Native. Migrations run at startup. Postgres is `pgvector/pgvector` on Postgres 18, the same major version as PGlite.
  - `apps/server/compose.yml` for local dev: `postgres` (pgvector image, reachable only from the server, so no password) + `server`. `deploy/home-hub/compose.yml` runs a hub on PGlite with its data in a volume.
  - CI runs the server tests on PGlite and again on Postgres (`TEST_DATABASE_URL`: one new database per test), then builds the image and checks it answers health.
  - Recommended free host ([ADR-0023](../decisions/0023-free-cloud-supabase-render.md)): Supabase Postgres through its session pooler, with TLS verified against Supabase's CA (`sslmode=verify-full&sslrootcert=` in `DATABASE_URL`, the CA as a Render Secret File), plus a Render free web service built from the Dockerfile. Every table has row level security on with no policies, so only the owner (the server) sees rows, never a host's auto-generated API. Guide: [setup-cloud](../user-guide/setup-cloud.md). An own server (a VPS) uses `deploy/cloud/`: Compose with Postgres + pgvector, the server, Caddy for HTTPS, and a daily `pg_dump`; guide: [Your own server](../user-guide/setup-cloud.md#your-own-server). Release builds: [Releasing](../conventions/releasing.md).
  - Backups: on hosts that provide none (Supabase Free), the devices' full copies are the recovery path; `pg_dump` (cron on the host, or a provider feature) where available.
