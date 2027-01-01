# 0045 — The hub's PGlite folder is encrypted by our own file layer, with AES-XTS pages

- **Status:** Accepted (decided 2026-12-29, [R47](../open-questions.md#resolved)); the file layer passed step 1's power-cut tests (2027-01-01, [below](#power-cuts-measured-2027-01-01)) and the server switches a hub over (step 2) and saves its device's copy encrypted (step 4); the rest of [v0.11.1](../roadmap.md#v0111--the-hubs-data-encrypted) not yet
- **Date:** 2026-12-29
- **Builds on:** [ADR-0036](0036-recovery-key-age-identity.md) (its *Not covered* line on PGlite ends here), [ADR-0016](0016-deployment-modes-home-hub.md), [ADR-0024](0024-hub-sidecar-node-single-executable.md); changes [ADR-0021](0021-server-organizes-as-a-device.md)'s copy on disk; spec [hub encryption](../product/hub-encryption.md)

## Context
A Home Hub's data folder holds every entry in readable files. PGlite has no encryption setting, and the hub must keep running on Windows Home, in Docker and with no paid service.

PGlite exports `BaseFilesystem`, a class a program can extend to supply the file operations the database uses.

## Decision
- **An encrypting `BaseFilesystem`** in `apps/server/src/db/encrypted/`. It passes each 8 KB page through `node:crypto` before it reaches the disk. No new dependency.
- **AES-256-XTS**, the mode BitLocker and LUKS use for disks. It keeps a page the same size, so one database page stays one disk write and Postgres' own crash recovery works as designed.
- **Each file** starts with a 4 KB header: a format version, a random file ID, a check of the key, and which page the file ends in and where. That end counts only while the page is the last one, so a crash between writing a page and the header never shortens a file. The header is written as one whole sector. The tweak is the file ID and the page number. It doesn't use the path, because Postgres renames its log files.
- **A 512-byte sector of zeros on disk reads as zeros,** which is what a file that grew but wasn't written looks like after a crash.
- **The database waits for the disk.** PGlite starts Postgres with `-F`: a change is confirmed while it is only in the system's memory. An encrypted folder is opened without it (`durableStartParams`), and the file layer passes Postgres' flushes on, which PGlite's own folders on disk never do. **Readable folders wait too** (`DurableNodeFS`, decided 2027-01-01, [R50](../open-questions.md#resolved)): PGlite's own layer with the flush added.
- **An existing hub is switched inside its folder:** an encrypted copy in `encrypting/`, compared table by table, then renamed to `encrypted/`. That one rename decides which data is the hub's, so a crash before it is undone and one after it is finished. Swapping two folders would need two renames, and a Docker volume can't be renamed.
- **The key** is 64 random bytes: `HUB_DATA_KEY`, from Credential Manager on Windows or `/secrets` in Docker, with a copy encrypted to the recovery key (age, in `data-key.json`) in the folder. It is sealed again at every switch: a key left by an earlier try may be lost. The file's header lets a wrong key be told apart from a damaged file.
- **Snapshots** are still the plain tarball inside an age file, so the recovery key alone opens them.
- **The server device's copy** is held in memory and saved whole with `node:sqlite`'s `serialize()`, encrypted with AES-256-GCM under a key derived from the same one. The file starts with a version mark (`AVCOPY01`) and a random nonce. It is saved on stop, after 5,000 changes or once an hour, only if something new was pulled: each save writes the whole copy, and the next pull brings back the rest. It is taken between the store's transactions, so it never holds half of a change.
- **PGlite stays pinned.** `BaseFilesystem` is exported but little documented, so an upgrade must pass the file layer's tests on both Windows and Linux.

## Measured (2026-12-29)
A throwaway prototype on the author's PC, PGlite 0.5.14 with pgvector on Node 24, 20,000 made-up entries with 768-number vectors:

| | Plain | Encrypted |
|---|---|---|
| Files with readable entry text | 7 | 0 |
| Folder | 202 MB | 206 MB |
| First start, making the database | 1.9 s | 16.3 s |
| Later start | 0.23 s | 0.29 s |
| Insert 20,000 rows | 2.3 s | 2.8 s |
| 500 single updates | 120 ms | 126 ms |
| 1,000 lookups | 231 ms | 243 ms |
| Search by meaning, first / again | 183 / 97 ms | 379 / 103 ms |
| `VACUUM FULL` | 1.0 s | 4.8 s |

One run each, so small differences mean little. Nine forced kills during writes, on three copies, lost no confirmed row, and the database opened and reindexed each time. **Not tested then:** a power cut; Linux; the conversion; 50,000 entries.

## Power cuts, measured (2027-01-01)
`pnpm --filter @avchetan/server power-cuts` runs a database with text and vector indexes on a simulated disk and cuts the power at random writes. What was flushed stays. Of the rest, any part may be there: whole writes, single sectors, only a file's new length, or nothing. Then it opens what is left, compares every row, uses each index, writes and reopens. In about half the cases the power also goes again during the repair.

| Files | Every confirmed change there | Rows lost | Damaged |
|---|---|---|---|
| Plain, as hubs run today (`-F`) | 1 | 4 | 15 |
| Plain, flushing | 34 | 0 | 0 |
| **Encrypted, flushing** | **212** | **0** | **0** |

**So the encrypted folder is safer than today's,** and what makes the difference is the flushing. The simulated disk is harsher than most real cuts: systems write changes out within seconds by themselves. A real power cut was not tried.

The cost on the author's PC, 20,000 rows with 256-number vectors, one run each:

| | Plain, today | Encrypted, flushing |
|---|---|---|
| First start, making the database | 2.0 s | 4.5 s |
| Later start | 0.15 s | 0.15 s |
| Insert 20,000 rows at once | 0.76 s | 0.94 s |
| 500 single commits | 87 ms | 1,261 ms (2.5 ms each) |
| 1,000 lookups | 150 ms | 118 ms |
| Search by meaning, first | 62 ms | 159 ms |
| `VACUUM FULL` | 0.16 s | 0.37 s |

The prototype's 16 s first start came from Windows' virus scanner, which reads a changed file at each opening; the layer now keeps recently used files open. 

**Sync, measured in step 2 (2027-01-01):** `bench:sync` with the 50,000-entry demo (147,309 rows), all up and then all down to a new device. The limit is 20% over v0.11.0; the differences are noise. A push writes 500 rows in one commit, so waiting for the disk costs little.

| Hub's files | Up | Down |
|---|---|---|
| Readable, not flushing (v0.11.0), two runs | 71.3 / 68.6 s | 31.4 / 31.9 s |
| Readable, flushing, one run | 70.2 s | 32.7 s |
| Encrypted, flushing, two runs | 69.7 / 70.5 s | 31.8 / 31.5 s |

## Alternatives considered
- **AES-GCM per page.** It would also detect changed bytes, but needs 28 more bytes per page. A crash between the page and its tag would make a page unreadable that Postgres could otherwise repair. Rejected for the live files.
- **BitLocker only,** today's advice. Not on every Windows edition in full, and it doesn't cover a copied folder. Kept as advice.
- **Windows' file encryption (EFS).** Not on Windows Home. Rejected.
- **Encrypting columns.** Search and vectors need readable text. Rejected.
- **The database in memory, saved encrypted.** Loses entries on a crash. Fine for the server device's copy, which can be pulled again; rejected for the hub.
- **SQLCipher for the server device's copy.** `node:sqlite` can't use it, and a native module would have to ship beside the single program. Rejected.

## Consequences
- Someone who can write to the folder can damage or roll back pages without the encryption noticing. It protects reading, which is the goal here.
- File sizes and names stay visible.
- The hub's memory use grows with the server device's copy: 96 MB more with 50,000 entries, and another 81 MB for a moment while saving ([measured](../product/hub-encryption.md#plan)). SQLite lets a copy loaded this way grow to 1 GB, about 600,000 entries at the demo's size; past that its writes fail and the hub stops organizing and answering, though the entries themselves are safe.
- Each commit waits for the disk, about 2.5 ms on an SSD.
- An older hub can't open the folder. Going back means restoring a snapshot.
- **A data folder put in place of the hub's own is accepted** when one of this PC's recovery keys opens its key copy, and that key then replaces the stored one, because the copy in the folder decides. The recovery key's public half is no secret, so someone who can write to the folder can make one that opens. It gives them nothing to read, and such a person can already damage or roll back the data. Found in the v0.11.1 security review; it was decided to leave it ([R51](../open-questions.md#resolved)).
- **Restoring older data doesn't undo a removal or a new recovery key** (v0.11.1 security review). The hub keeps `hub-access-<server ID>.json` in `BACKUP_DIR`: the data epoch, the recovery key's public half, and the IDs of removed devices. It is written at start and after every pairing, removal and new recovery key. When the data's epoch isn't the file's at start ([ADR-0025](0025-server-data-epoch.md): restored or moved in), the hub applies the file before it listens and seals its data key again. Without the file, the restored data is believed.
- Losing the key and every recovery key loses the hub's folder. The paired devices still hold all entries.
