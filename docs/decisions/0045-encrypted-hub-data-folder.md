# 0045 — The hub's PGlite folder is encrypted by our own file layer, with AES-XTS pages

- **Status:** Accepted (decided 2026-12-29, [R47](../open-questions.md#resolved)); not built yet, [v0.11.1](../roadmap.md#v0111--the-hubs-data-encrypted). Step 1's power-cut tests must pass before the rest is built
- **Date:** 2026-12-29
- **Builds on:** [ADR-0036](0036-recovery-key-age-identity.md) (its *Not covered* line on PGlite ends here), [ADR-0016](0016-deployment-modes-home-hub.md), [ADR-0024](0024-hub-sidecar-node-single-executable.md); changes [ADR-0021](0021-server-organizes-as-a-device.md)'s copy on disk; spec [hub encryption](../product/hub-encryption.md)

## Context
A Home Hub's data folder holds every entry in readable files. PGlite has no encryption setting, and the hub must keep running on Windows Home, in Docker and with no paid service.

PGlite exports `BaseFilesystem`, a class a program can extend to supply the file operations the database uses.

## Decision
- **An encrypting `BaseFilesystem`** in `apps/server/src/db/`. It passes each 8 KB page through `node:crypto` before it reaches the disk. No new dependency.
- **AES-256-XTS**, the mode BitLocker and LUKS use for disks. It keeps a page the same size, so one database page stays one disk write and Postgres' own crash recovery works as designed.
- **Each file** starts with a 4 KB header: a format version, a random file ID and the length of the last, partly filled page. The tweak is the file ID and the page number. It doesn't use the path, because Postgres renames its log files.
- **A page of zeros on disk reads as zeros,** which is what a file that grew but wasn't written looks like after a crash.
- **The key** is 64 random bytes: `HUB_DATA_KEY`, from Credential Manager on Windows or `/secrets` in Docker, with a copy as an age file encrypted to the recovery key beside the folder. The file's header lets a wrong key be told apart from a damaged file.
- **Snapshots** are still the plain tarball inside an age file, so the recovery key alone opens them.
- **The server device's copy** is held in memory and saved whole with `node:sqlite`'s `serialize()`, encrypted with AES-256-GCM under a key derived from the same one.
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

One run each, so small differences mean little. Nine forced kills during writes, on three copies, lost no confirmed row, and the database opened and reindexed each time. **Not tested:** a power cut, where writes the program made may not have reached the disk; Linux; the conversion; 50,000 entries.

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
- The hub's memory use grows with the server device's copy; measured before it ships.
- An older hub can't open the folder. Going back means restoring a snapshot.
- Losing the key and every recovery key loses the hub's folder. The paired devices still hold all entries.
