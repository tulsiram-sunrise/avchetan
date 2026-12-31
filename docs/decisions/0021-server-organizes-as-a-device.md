# 0021 — The server organizes entries as one more device

- **Status:** Accepted
- **Date:** 2026-11-02
- **Refines:** [ADR-0010](0010-device-first-extraction-server-fallback.md) (how the server applies its results)

## Context
[ADR-0010](0010-device-first-extraction-server-fallback.md) has the server organize entries that devices left waiting. Turning a model's answer into activities, tasks, tags, entities and categories, with derived IDs, last-write-wins and outbox bookkeeping, is about a dozen repository functions, all written for the clients' SQLite schema. Writing them again for Postgres would give two copies that must never drift: if they did, a phone and the server would organize the same entry differently and overwrite each other.

## Decision
- The server runs **its own device** in-process: a client store on an in-memory `node:sqlite` database, with a sync engine that talks to the server's own HTTP app (no network), and the apps' pending processor. It organizes entries with exactly the code the apps use, and its results sync like any device's.
- Its device ID is derived from the server ID, so it stays one device across restarts. It registers with platform `server`.
- It authenticates with a random token made on every start and held only in memory. The token is accepted like the sync token and is not rate limited.
- The server picks the candidates in Postgres: pending, under the attempt cap, out of any lease, and either from a device registered as `delegate` or older than `FALLBACK_GRACE_MINUTES` by the database's clock. `local_only` entries are candidates only when every server model is local. The device's copy then checks each candidate is still claimable, and the processor takes the lease, as on a client.
- A push from another device wakes it, so a `delegate` device's entries are organized within seconds.
- The model comes from env (`EXTRACTION_PROVIDER`, `EXTRACTION_MODEL`, `OLLAMA_BASE_URL`, `<PROVIDER>_API_KEY`). With no provider it organizes nothing. Settings don't sync, so the server uses the default for whether the model may create categories.

## Consequences
- One implementation of extraction and of applying its results.
- The server holds a second copy of the synced data in memory, pulled again on every start. Small for one person's entries; revisit if a pull from zero becomes slow. **Revisited in v0.7.0:** see [The copy on disk](#the-copy-on-disk-v070-2026-12-12).
- The server claims through sync rather than `FOR UPDATE SKIP LOCKED`. A device that pushes its own lease late can still overlap with the server; derived IDs make the duplicate harmless, as ADR-0010 already relies on.
- Writing the copy's seed categories exposed a bug for every new device: seeds now carry a fixed old timestamp, so they never overwrite a rename.

## The copy on disk (v0.7.0, 2026-12-12)
Measured on Day 1 of [v0.7.0](../roadmap.md#v070--faster-and-clearer-answers) with the 50,000-entry demo, the in-memory copy pulled all 147,309 rows again at every start and held about 120 MB more, and Ask, the brief and fallback extraction waited for it after every restart ([R27](../open-questions.md#resolved)).
- **`SERVER_DEVICE_FILE`** (optional, Zod-checked): the device keeps its copy in that file (`node:sqlite`, WAL) and keeps its sync cursor, so a start only catches up. Unset, it stays in memory as before (hosts whose disk doesn't last). The file must be outside `PGLITE_DATA_DIR`, which a restore needs empty; the env check refuses it inside.
- **Set** by the desktop hub (`server-device.db` next to `pglite-data`) and both Compose files (a `/device` volume). Never backed up: it is rebuilt from the hub.
- **A file from another server, or from before the hub's data was restored or moved in** (a new data epoch, [ADR-0025](0025-server-data-epoch.md)), is started again instead of followed: the engine would otherwise push every row it holds back to the hub, undoing the restore. This one check at start covers the desktop's restore and import and Docker's restore.
- **A file that won't open or fails `PRAGMA quick_check`** is moved aside as `.broken` and the device pulls everything again, with a warning that names only the error.
- **Measured** (`bench:server-device`, the same hub each time, on the author's PC): in memory, every start pulled everything in about 24 s and the process settled at 592–649 MB; with the file, the first start pulled everything in 30 s and **later starts caught up in 0.2 s, at 496 MB**. (Day 1's 66 s was a hub just filled in the same process.)
- Like the hub's PGlite data, the file isn't encrypted by Avchetan; the guides' advice to turn on Windows Device Encryption or BitLocker covers it. **Changed in v0.11.1** for a hub whose data is encrypted: the copy lives in memory again, but is saved encrypted (`server-device.db.encrypted`), so a start still only catches up ([ADR-0045](0045-encrypted-hub-data-folder.md), [spec](../product/hub-encryption.md#4-the-hubs-working-copy)). Elsewhere it is as above.
