# Sync Protocol

Single-user, multi-device, outbox-based delta sync with Last-Write-Wins. Implemented in `packages/sync` (client engine + `./protocol` schemas) and `apps/server` (endpoints). Decisions: [ADR-0004](../decisions/0004-outbox-sync-lww.md), [ADR-0005](../decisions/0005-server-cursor-and-tombstones.md).

## Guarantees

- **Eventual convergence:** all devices that complete a sync cycle after the last write hold identical rows.
- **No lost local writes:** a change leaves the outbox only after the server acknowledges it.
- **No missed remote writes:** pulls use a server-issued, gap-free cursor, not device clocks.
- **Deletes propagate:** deletes are tombstones (`deleted_at`) and sync like updates.
- **Idempotent:** pushing or pulling the same data twice has no further effect.

Non-goals: field-level merging, CRDTs, real-time push. Last whole-row write wins; for a single user this is acceptable.

## Outbox

`sync_outbox` holds **pointers**, not payloads: `(table_name, record_id)` primary key, `enqueued_at`, `attempts`, `last_error`, `by_user`.

- The repository layer upserts the outbox row in the **same transaction** as the data write (`INSERT … ON CONFLICT(table_name, record_id) DO UPDATE SET enqueued_at = excluded.enqueued_at, attempts = 0, last_error = NULL`). Ten edits to one task = one outbox row.
- At push time the engine reads the **current** row for each pointer. Deletes are just rows with `deleted_at` set — there is no separate DELETE operation. (The original spec's `operation`/`payload` columns are dropped.)
- After ack, the engine deletes the outbox row **only if `enqueued_at` is unchanged** since it was read, so an edit made during an in-flight push is not lost.

## Conflict resolution (LWW)

A version is the pair `(updated_at, updated_by_device)`. Incoming wins iff it is lexicographically greater than the stored version. Applied identically on the server (push) and on clients (pull). Equal versions = same write → no-op.

**Clock safety:**
- `clock.now()` is monotonic per device: `max(Date.now(), last + 1ms)`, persisted in `sync_state.clock_last`.
- Server rejects pushed rows with `updated_at` more than 5 minutes ahead of server time (`rejected: clock_skew`); client surfaces "device clock is wrong" and retries after correction.
- Clients never use their clock to decide *what to pull* — only the server cursor.
- After applying a pulled page, a client moves its clock past the newest `updated_at` in it (`clock.observe`). Otherwise an edit made right after pulling from a device with a faster clock would carry an older time and silently lose.
- The server compares `updated_by_device` with `COLLATE "C"`, the byte order clients use, so both sides pick the same winner.

**Local edits vs incoming pull:** if a pulled row loses LWW against the local row, it is skipped (the local row is in the outbox and will win on the server too). If it wins, it overwrites the local row and any outbox pointer for that record is removed (the local change already lost). **Since v0.5.0** ([ADR-0034](../decisions/0034-two-device-edits-keep-the-loser.md)): when that waiting change was a hand edit (`sync_outbox.by_user`) and a field the person sees differs, the local row is first kept in the client-only `sync_conflicts` table and shown as *Changed on two devices*.

**Special cases:**
- `raw_logs.content` is immutable; a mismatch on the same ID is a bug → log error, keep server version.
- `is_user_edited` rows are never overwritten by *extraction*, but normal LWW still applies between devices.

## Push — `POST /v2/sync/push`

Request (the opened body; on the wire it is sealed, [protocol 2](#protocol-2-v060)):
```json
{
  "batchId": "0192…",
  "changes": [
    { "table": "tasks", "row": { "id": "…", "title": "…", "updatedAt": "…", "updatedByDevice": "…", "deletedAt": null, "…": "…" } }
  ]
}
```
- Max 500 changes per request, and 2 MB (the hub refuses more); the engine cuts a batch at 1 MB, so many icons go in several requests, and loops until the outbox is empty.
- Rows are validated per table with the Zod schemas from `@avchetan/sync/protocol` (camelCase on the wire).
- The hub stamps every row with the device that signed the push (`updated_by_device`), whatever the row says, and never changes a row's `origin_device_id` once it exists ([R28](../open-questions.md#resolved)).

Server, inside one transaction per request, one statement per table for all of that table's rows (since v0.6.0; before, one per row):
```
INSERT … ON CONFLICT (id) DO UPDATE SET …, server_seq = nextval('sync_seq')
WHERE (excluded.updated_at, excluded.updated_by_device) > (t.updated_at, t.updated_by_device)
```
New inserts also take `nextval('sync_seq')`. Rows the statement didn't write are looked up together to tell a retried push of the same version from one that lost. Should a push name the same row twice, only its newest copy is written (Postgres can't update one row twice in a statement); both copies are acked. Rows get their sequence numbers table by table, in the order tables first appear in the push, so a pull doesn't return a push's rows in the exact order they were sent; nothing depends on that order. Then the embedding/fallback workers are nudged for affected `raw_logs`.

Response:
```json
{ "acked": [ { "table": "tasks", "id": "…" } ],
  "rejected": [ { "table": "…", "id": "…", "code": "validation | clock_skew | unknown_table", "message": "…" } ],
  "serverTime": "2026-10-26T14:03:11.402Z" }
```
Rows that lost LWW are **acked** (the conflict is resolved) and, since v0.5.0, marked `"lost": true` in `acked[]` (an additive field; a retried push of the same version is not marked). A device keeps a lost hand edit it pushed as a conflict ([ADR-0034](../decisions/0034-two-device-edits-keep-the-loser.md)). The client reads the rows to push, acks and rejects them with one statement per table too, not one per row (on the PC each statement is a call into Rust). Rejected rows stay in the outbox with `attempts++`; after 10 attempts they're flagged in the UI ("sync issue") and skipped until the user acts. An `unknown_table` refusal (a table the hub's version doesn't have yet) counts no attempt: the row waits for the hub to be updated, is sent again when the hub reports a new version (`sync_state.hub_version`) or the row is edited, and the status shows *waiting for the hub* (`hub_outdated`, [R40](../open-questions.md#resolved)).

## Pull — `POST /v2/sync/pull` with `{ "cursor": <n>, "limit": 500 }`

```json
{ "changes": [ { "table": "activities", "row": { … }, "seq": 1043 } ],
  "nextCursor": 1043, "hasMore": false, "remaining": 0 }
```
- Returns rows from all synced tables with `server_seq > cursor`, ordered by `server_seq`, including tombstones.
- `remaining` (optional; servers before v0.4.0 leave it out): rows after this page, counted only while `hasMore`. A client shows it as the progress of a long first download (*Downloading your history… 12,000 of 50,000*).
- `purgedBefore` and `purgedThrough` (optional, from v0.10.2, [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)): how far the hub has purged deleted screen time. At its last run it kept no such deletion made before `purgedBefore`; `purgedThrough` is the highest `seq` it ever purged, so a device whose cursor is below it at a pull's first answer may have missed a deletion. After its last page a device drops its own deleted screen time older than `purgedBefore`, except what waits in its outbox. One that missed a deletion pulls everything again and then drops the screen time the hub no longer sent.
- Client applies each page in one local transaction with LWW, then stores `nextCursor` in `sync_state.pull_cursor` **in the same transaction**. Loop while `hasMore`, yielding to the UI between pages so the app's own reads run. A page is applied with one lookup per table and multi-row inserts, not a statement per row. The phone asks for pages of 200 (`"limit": 200`), so the screen waits less for each transaction.
- Applying pulled rows does **not** enqueue the outbox.
- Rows pushed by this device come back in the pull; LWW makes them no-ops.
- `cursor=0` = full bootstrap (new device or reset). A pull of everything (a new device, or new columns after an update) keeps its position in `sync_state.refill_cursor`, written in each page's transaction, and resumes there after an interruption instead of starting over; a new server or data epoch clears it.
- Rate limits per device and minute: 600 pulls, 60 of everything else. A first download of 50,000 entries is about 150,000 rows: 750 pages of 200.

Sequence gaps from rolled-back transactions are harmless (cursor is "greater than", not "next").

Concurrency caveat: if two transactions take sequence numbers and the lower one commits *after* a pull has already read past the higher one, that pull skips the row forever. Mitigation: **every server write that takes `nextval('sync_seq')`** (the push handler; the server's own device writes through push like any other) runs inside `pg_advisory_xact_lock(SYNC_WRITE_LOCK)`, so sequence numbers are assigned and committed in order. Single user → negligible contention. A helper `withSyncWrite(tx => …)` in `apps/server` is the only way to write synced tables on the server.

## Sync cycle

```
cycle():
  if !network.online or no server configured → return
  acquire in-process mutex (one cycle at a time)
  push loop until outbox empty or error
  pull loop until !hasMore
  then: wake pending-processor (logs may have been processed elsewhere)
  record last_push_at/last_pull_at; emit 'sync:done' (UI invalidates queries)
```

Triggers:
- 2 s debounce after any local write that enqueued the outbox.
- Network transition offline → online.
- Every 30 s while the app is in foreground / dock process alive; every 15 min via background task on Android. Another device's change therefore reaches this one within about 32 s, inside the 60 s target.
- Android: when the app leaves the screen, and when a write lands while it is off screen. Android pauses JS timers off screen (requests still run), so the debounce above would otherwise hold the change until the app is opened again.
- Android: the app coming back to the foreground.
- Manual: *Sync now* in Settings → Hub & sync (phone: More → Sync), the `/sync` command, pull-to-refresh on the phone.

Failures: exponential backoff 2 s → 5 min with jitter; reset on success or network transition. HTTP 401 → stop and show *pair again* (`unauthorized`); a device with addresses but no key does the same without sending anything (`pair_again`).

**Order matters on reconnect:** sync first, then process pending logs — the server or another device may already have processed some of them.

## Bootstrap & reset

- New device: makes its own ID (UUIDv7, `sync_state.device_id`), pairs (`/v2/pair`), then `POST /v2/devices/register` (name, platform, extraction mode, time zone, brief time; sent again whenever one changes). Pull from cursor 0.
- **The server a device expects** (`sync_state.expected_server_id`): the `serverId` a pairing code names, or else the first server that answers after the connection is saved. Saving is always the user's own act (Settings, pairing, the hub's switch or port), so it may move to a new server even at the same address (a rebuilt cloud server); a sync in the background never moves it. A device from before this was kept expects the server it last synced with. Before anything else, each sync reads `/v2/health` (no token, with a random `challenge` the hub answers with a `proof` that it holds the token, [ADR-0033](../decisions/0033-hub-proves-itself-before-the-token.md)) at every saved address and every address the hub last reported (`/v2/pairing` after a sync, at most every 10 minutes, `sync_state.learned_urls`), all at once, and uses the first where the expected server answers and proves itself (when none answers, the phone also looks for `_avchetan._tcp` on the local network, which the desktop hub announces through Windows' mDNS; an address found there must prove itself the same way, and so must one the PC gives over Bluetooth when the person taps **Find my PC nearby**, [spec](../product/screen-time-goals.md#4-find-my-pc-over-bluetooth)); an address where a **different** server answers gets nothing more and the next is tried (away from home, Tailscale still reaches the hub). Only when no address has the expected server and some had another does sync stop, with the status `wrong_server` (*A different server answered at this address. Pair again.*): no token, no row and no registration is sent. This covers a saved home address that, on a café's or hotel's Wi-Fi, belongs to someone else's machine. Copying the hub's `serverId` is no longer enough: without the proof no token is sent (a saved address that fails it reports `unauthorized`). Someone relaying to the real hub on the same network still could; per-device keys and encrypted hub traffic in [v0.6.0](../roadmap.md#v060--security) close that.
- **Moving to another server** happens only by pairing again or saving the connection again. When a device that has synced before then sees a different `serverId` (a cloud server, a rebuilt hub), it re-points the outbox at every row of every synced table, tombstones included, and resets the server ID, epoch, cursors and registration, all in **one transaction** (`store.sync.setStates(…, { requeue: true })`), then pulls from 0. An app closed half-way can't keep the new server with the old cursor and skip rows. The new server gets the device's whole history. Rows it already has from other devices settle by LWW.
- **A server whose data went back in time** ([ADR-0025](../decisions/0025-server-data-epoch.md)): `/v2/health` also returns a `dataEpoch`, kept in `server_meta.data_epoch`. It changes when the server's data is restored from a snapshot (`restoreSnapshot` clears it, and the next start makes a new one) or moved in from elsewhere (the server starts once with `RESET_DATA_EPOCH=true`; the desktop app does this after **Use data from a hub I ran before**). A device that sees the same `serverId` with a different `dataEpoch` than it saved asks for it again in the sealed `/v2/pairing` (from v0.11.1; health can be changed on the way) and, if that confirms it, does the same as for a new server, and registers again. A device with no saved epoch (from before epochs existed), or a server that sends none, just saves it and carries on.

## Schema evolution

- Wire payloads include only known columns; unknown incoming fields are dropped by Zod (`.strip()`), so an older client tolerates a newer server.
- Additive changes only (new nullable columns, new columns with a default such as `tags.makes_private`, new tables). Renames/removals require a migration plan ADR. A missing nullable field reads as null, except a column marked `keepWhenMissing` in the spec (`routines.holds_tasks`), which keeps the stored value, and a missing defaulted field as its default, so a newer server accepts an older client.
- **Catch-up after an update:** an older app drops columns it doesn't know when it pulls, and Last-Write-Wins later skips the same version. So each device stores the synced columns it last pulled with (`SYNCED_COLUMNS_FINGERPRINT` in `sync_state.pulled_columns`); when they differ after an update it pulls from cursor 0 once and also takes rows of the same version (the same write, with the server's full columns). Normal pulls still skip them.
- **Known gap:** an older app that changes a row pushes it without the new column, which then takes its default. Update every app before using a new synced field.
- **Values a newer app adds** ([ADR-0032](../decisions/0032-sync-tolerates-unknown-values.md)): enum columns on the wire take any lowercase `snake_case` value and the repeat rule any JSON object, Postgres has no CHECK on synced enum columns, and clients and the hub store and pass such values on unchanged. Code narrows where it reads: an unknown value falls back safely (an unknown privacy value counts as private, an unknown status shows as *Saved*, an unknown routine kind or a rule it can't read makes no days), never a crash.
- **Rows it can't read** (a bad ID or timestamp, a missing field) are set aside in the client-only `sync_set_aside` table with the rest of their page applied, tried again on every sync, and replaced by a readable version of the same row. The sync status counts them and tells the user to update ([troubleshooting](../user-guide/troubleshooting.md#sync_set_aside)).
- **The order to roll out a new value:** ship the code that reads it everywhere first, then a release that writes it. Devices from before ADR-0032 (v0.4.x and older) still break on any unknown value, so v0.5.0 adds none.
- The protocol has a version header `X-Avchetan-Protocol: 2` (`PROTOCOL_VERSION`); the server rejects unsupported majors with 426.

## Protocol 2 (v0.6.0)

Part of [v0.6.0](../product/security-v0.6.0.md). Decided in [ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md). The hub answers only protocol 2, and `packages/sync` (the apps' API client, finding the hub, the engine, pairing) and both apps' pairing screens speak it ([pairing](deployment-modes.md#pairing-no-typing-of-tokens)).

Routes: `GET /v2/health?challenge=` (open); sealed `POST` to `/v2/pair`, `/v2/devices/register`, `/v2/devices/remove`, `/v2/sync/push`, `/v2/sync/pull`, `/v2/status`, `/v2/pairing`, `/v2/pairing-codes`, `/v2/recovery-recipient`, `/v2/recovery-key/devices`, `/v2/recovery-key`, `/v2/recovery-key/copy`, `/v2/recovery-key/copy/taken`, `/v2/search`, `/v2/ask` (a sealed stream), `/v2/brief`, `/v2/command`, `/v2/teach`, `/v2/plan`. `/v1/health` answers apps from before v0.6.0 with a proof they can't match, so they send nothing and say *pair again*; every other `/v1` route answers `426`. The server's own device signs in like any other, with a key it makes on every start.
- No token. Each device has its own X25519 key pair; the hub's public key comes in the pairing QR, the device's goes to the hub when it pairs.
- Every signed-in call is `POST /v2/<route>` with its body (query parameters included) sealed with XChaCha20-Poly1305 under a key only that device and the hub can derive; the device, sent-at time, request ID, method and path travel in headers and are bound to the ciphertext. Replies are sealed the same way, one frame each (Ask streams numbered frames, the last marked final).
- The hub opens a request before it checks that it is within 5 minutes and that its request ID is new, and answers every refusal with the same `401`.
- `GET /v2/health?challenge=` stays open; the hub proves it holds the private half of the key from the QR.
- The hub sets `updated_by_device` from the device that signed the request, and keeps `origin_device_id` as the row was first written.
- **The recovery key** ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)): the hub keeps only its public half (`server_meta.recovery_recipient`), set by the first device through `/v2/recovery-recipient` and reported by `/v2/pairing` and `/v2/pair`. `/v2/pairing-codes` may carry the key sealed with a one-time transfer key that travels only after `#` in the pairing code; the hub hands it out once, with the `/v2/pair` answer that uses the code.
- **A new recovery key** (v0.7.0, [ADR-0037](../decisions/0037-making-a-new-recovery-key.md)): a paired PC lists the devices (`/v2/recovery-key/devices`), seals the new key to each one's own public key (`protocol/recovery-copy.ts`) and sends the copies with the new public half (`/v2/recovery-key`), which the hub takes only if no device is left out. A device that finds the hub's key isn't the one it holds fetches its copy (`/v2/recovery-key/copy`) before asking the person, and confirms it (`/copy/taken`).
- A request that opens but was sent more than 5 minutes from the hub's clock answers a sealed `clock_skew` with the hub's time, not the `401`: only the device's own key could make it, so the device can show its clock fix.
- A reply's HTTP status is part of its associated data. A plain (unsealed) refusal is believed only for `unauthorized`, `protocol_unsupported`, `rate_limited`, `payload_too_large` and `busy`; anything else is `bad_response`.
- Pairing again: a paired device that isn't removed replaces its key with a code only with `previousKeyProof` made with its old key, else `409 device_already_paired` ([ADR-0035, Day 16](../decisions/0035-protocol-2-encrypted-envelope.md#added-on-day-16-2026-12-06-after-the-releases-security-review)). `/v2/pair` requests have their own replay guard.

## Tests required

See also [testing](../conventions/testing.md).

Two in-memory SQLite clients + PGlite server: concurrent edits, delete vs edit, offline divergent edits, interrupted push (ack lost), duplicate pushes, pull pagination across tables, clock skew rejection, cursor bootstrap.
