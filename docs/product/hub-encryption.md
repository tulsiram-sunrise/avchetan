# The hub's data encrypted (v0.11.1)

**Status:** planned in detail 2026-12-29 ([R47](../open-questions.md#resolved)). Released 2027-01-01 as [v0.11.1](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.11.1): a hub on a PC or in Docker encrypts its data and its working copy, and the security review's findings are fixed or listed. Closes the gap left in [v0.6.0](security-v0.6.0.md#13-the-pcs-database-encrypted). Roadmap: [v0.11.1](../roadmap.md#v0111--the-hubs-data-encrypted). Architecture: [ADR-0045](../decisions/0045-encrypted-hub-data-folder.md).

## Why

On a PC that runs a Home Hub, the app's own database has been encrypted since v0.6.0, but the hub keeps the same entries beside it in readable files:

| File | Today | After |
|---|---|---|
| `pglite-data` (the hub's database) | Readable | Encrypted |
| `server-device.db` (the hub's working copy) | Readable | Encrypted |
| `pglite-data-before-restore-…` (kept by a restore) | Readable | Encrypted, or removed after asking |
| Daily snapshots | Encrypted since v0.6.0 | No change |

v0.6.0 said PGlite can't be encrypted. PGlite lets a program supply its own file layer, and a prototype on 2026-12-29 showed that this works ([measurements](../decisions/0045-encrypted-hub-data-folder.md#measured-2026-12-29)).

## What it protects

- **Protects** a copied data folder, a cloud backup of the user's profile, a disk taken out of the PC, or a copied Docker volume.
- **Doesn't protect** against someone signed in to the same Windows account, or against whoever takes a whole Docker machine, since its key is on the same machine. The guides say so and keep recommending BitLocker or disk encryption.
- A Cloud server on Postgres isn't changed: its database host encrypts its disks, or doesn't.

## 1. The key

- A random key only for the hub's files, made by the hub's owner program and never shown.
- **Windows:** made by the app and kept in Credential Manager (`hub:server:data-key`, which the app's screens can't read), passed to the hub program at start like its other secrets. When a recovery key on this PC opens the copy in the data folder, that copy decides: a folder brought from elsewhere opens by itself.
- **Docker** (decided 2026-12-29: encrypted too): `HUB_DATA_KEY` from the settings file, or made at the first start and kept in the `/secrets` volume, apart from the data.
- The server reads the key from `HUB_DATA_KEY`, or makes one and keeps it in `HUB_DATA_KEY_FILE`, which can't be inside the data folder. With neither, the data stays readable.
- **A copy encrypted to the recovery key** sits in the data folder (`data-key.json`), as for the PC's database. When the key is lost (Windows reinstalled), a recovery key opens it; Settings asks for one with `hub_data_needs_recovery_key`. In Docker, `docker compose -f deploy/home-hub/compose.yml run --rm server node server.mjs unlock` does the same. It asks for the key without showing it, so the key isn't in the shell's history. A hub that starts without its key keeps trying, and its log gives this command; once unlocked, it opens by itself.
- Making a new recovery key writes that copy again.

## 2. Switching an existing hub

**Automatic** at the first start after the update (decided 2026-12-29), once the hub has the recovery key's public half. Without it the hub keeps its data as it is and the hub checklist says why, with a link to make a key.

1. Check there is free space for a second copy. If not: `hub_encrypt_no_space`, with how much is needed.
2. Make today's encrypted snapshot and check it.
3. Save the key and its encrypted copy.
4. Copy every file of the stopped database, encrypted, into `pglite-data/encrypting`.
5. Open the new folder and compare every table's row count and a checksum of its rows with the old one.
6. Rename that folder to `encrypted`, which is the switch, then delete the readable files.

It all happens inside `pglite-data`, because a Docker volume can't be renamed. Afterwards the folder holds:

| Name | What |
|---|---|
| `encrypted/` | The database |
| `data-key.json` | The key, encrypted to the recovery key |
| `PG_VERSION` | A note, not a version. It makes a hub older than v0.11.1 refuse to start; without it, that hub would make a new empty database there |

- Settings shows *Encrypting your hub's data…* while this runs. The hub tells the app its state in lines on its output (`data-state.ts`), never the key. A recovery key made while the hub runs gives an **Encrypt now** button. Devices keep their entries and sync afterwards.
- **Any failure** keeps the old folder in use, starts the hub on it, and shows `hub_encrypt_failed` with a fix. It tries again at the next start.
- **A crash** at any point is finished or undone at the next start.
- Nothing pairs again and the data epoch stays the same: the data hasn't changed.
- Deleting a file on an SSD doesn't guarantee that its old blocks are wiped at once. The guide says so in one line.
- **There is no way back to v0.11.0** on the encrypted folder. An older hub refuses to open it. The update guide says to restore the snapshot in that case.

New hubs start encrypted once a recovery key exists; until then they follow the same rule.

## 3. Moving and restoring

- **Restore a snapshot** writes an encrypted folder directly. A snapshot from before recovery keys goes back readable, by the same rule as above.
- **Use data from a hub I ran before…** accepts a readable folder, which is encrypted at the next start, or an encrypted one, which asks for its recovery key unless this PC has it. The key is tried before anything is copied.
- Folders left by earlier restores are listed with their dates and sizes, with **Delete**. They are never deleted without asking.

## 4. The hub's working copy

`server-device.db` can be rebuilt from the hub, so it needs no conversion: the readable file is deleted and pulled again once. After that the copy lives in memory and is saved as one encrypted file, `server-device.db.encrypted`. A crash loses only what the next pull brings back.

- **When it is saved:** on stop, after 5,000 changes, and otherwise at most once an hour, each time only if something new was pulled. The plan said every few minutes, but each save writes the whole copy (81 MB with 50,000 entries), and saving seldom only makes the pull after a crash a little longer.
- **A damaged file, or one from another hub's key,** is ignored and everything is pulled again.
- **A hub whose data is still readable** keeps its readable working copy until it is encrypted. The readable file, and one set aside earlier as `.broken`, is deleted at the first start after that.

This costs memory, so the choice was to come back to the user if the hub grew by more than 150 MB with 50,000 entries. It grows by about 96 MB ([step 4's result](#plan)).

## 5. The security review

Everything since v0.6.0, with the `security-auditor` and by hand: screen time and its goals, title names, app icons, themes and preferences, Bluetooth and mDNS discovery, the update check, the purge, taught recipes (can a synced or model-written recipe do more than its steps?), and this release's encryption. Findings that matter are fixed in the release; the rest go to [open questions](../open-questions.md). The [privacy guide](../user-guide/privacy.md) also gets the two reasons decided in R37: why the phone's database relies on Android's encryption, and why the home network doesn't use HTTPS.

## Plan

One PR per step, merged before the next.

| Step | What |
|---|---|
| 1 ✅ | The encrypted file layer, with its tests: random reads, writes and truncations against a plain file; forced kills; writes cut short or lost, as in a power cut; nothing readable on disk |
| 2 ✅ | The key, its recovery copy and the conversion in the server, with a crash test at each point |
| 3 ✅ | The PC: Credential Manager, progress, the errors, restore, import, old restore folders |
| 4 ✅ | The working copy, measured |
| 5 ✅ | Docker: the key, the recovery command, the image test in CI |
| 6 ✅ | The security review and its fixes |
| 7 ✅ | The guide: Home Hub, backup and restore, privacy, updating, troubleshooting |
| 8 ✅ | Test build, tried on a copy of a real hub folder, release v0.11.1 |

Step 1 decides whether the release goes ahead as planned. If the power-cut tests lose confirmed data that plain PGlite keeps, the work stops there and the options come back to the user.

**Step 1's result (2027-01-01): it goes ahead.** 212 simulated power cuts lost nothing. The same test showed that today's readable folder does lose confirmed changes, because PGlite doesn't wait for the disk; the encrypted one does ([measurements](../decisions/0045-encrypted-hub-data-folder.md#power-cuts-measured-2027-01-01)). Hubs that aren't encrypted yet wait for the disk too, from step 2 ([R50](../open-questions.md#resolved)).

**Step 2's result (2027-01-01).** The hub was killed while copying, after copying, after comparing and after the switch; each time the next start had every row and finished the switch. A failure at the same points leaves the hub running on whichever data is whole. On a copy of the 50,000-entry demo's hub (345 MB) the switch took 10.5 s and the hub answered after 12.7 s; none of 200 entries searched for was left readable, while it ran or after. Sync is as fast as before ([measurements](../decisions/0045-encrypted-hub-data-folder.md#power-cuts-measured-2027-01-01)). Starting is compared in step 3. Ask reads the working copy, so it is compared in step 4.

**Step 3's result (2027-01-01).** Tried in the real app with made-up entries: turning on, **Encrypt now**, both keys removed from Credential Manager and the recovery key typed in, a restore, deleting old data, and moving an encrypted folder in. **Starting is over the 20% limit:** the packaged hub answers after 0.58 s, against 0.45 s for v0.11.0 on the same data (medians of five starts with the 50,000-entry demo). About 0.06 s is waiting for the disk and 0.07 s the encryption. It is a fixed cost for each start.

**Step 4's result (2027-01-01): within every limit.** The packaged hub with an AI model set, on the 50,000-entry demo, against v0.11.0 on the same data (medians of four starts):

| | v0.11.0 | Encrypted |
|---|---|---|
| Hub answers after | 0.86 s | 0.81 s |
| Memory, running | 323 MB | 419 MB |
| Stopping | 0.11 s | 0.09 s |
| Ask's own work on seven questions, without the model | 0.13 s | 0.08 s |

So for a hub with a model, step 3's slower start is made up for: loading the copy into memory is quicker than checking the file was. A save holds another 81 MB for a moment. None of 100 entries searched for was left readable, while the hub ran or after.

**Step 5's result (2027-01-01).** `test:image` runs the image with the Home Hub's Compose file, here and in CI: a PC pairs and makes a recovery key, a restart encrypts the data, a search of the volumes finds no entry, the key file is deleted, another recovery key is refused, the right one unlocks the hub, and a second PC gets every entry. In Docker the switch needs a restart after the recovery key is made; the log says so. **A hub run from the source** stays readable unless `HUB_DATA_KEY_FILE` is set, since its key would lie beside its data.

**Step 6's result (2027-01-01).** Nothing critical or high. One medium and four low findings:

| | Finding | Now |
|---|---|---|
| Medium | Restoring a snapshot let a removed device back in and brought back the old recovery key | Fixed: the hub remembers both beside its backups ([ADR-0045](../decisions/0045-encrypted-hub-data-folder.md#consequences)) |
| Low | Someone on the network could change the data epoch in the open health answer and make devices send everything again, over and over | Fixed: a new epoch is confirmed in a sealed answer ([ADR-0025](../decisions/0025-server-data-epoch.md)) |
| Low | Moving hub data in that failed half-way left a copy, readable if the source was | Fixed: deleted at once, or at the app's next start |
| Low | Encrypting clears the data folder, so backups, the hub's key file or its token file kept inside it were deleted | Fixed: the hub refuses to start with those settings and names the one to move |
| Low | A data folder put in place of the hub's own is accepted, and its key replaces the stored one | Left as it is ([R51](../open-questions.md#resolved)): it gives nothing to read |

The rest was found sound: taught recipes (a recipe can only do its listed steps, whoever wrote it), themes and preferences, app icons and window titles, Bluetooth and mDNS discovery, the update check, the purge, log messages, and the apps' permissions.

**Step 8's result (2027-01-01).** Tried with the test build and with copies:
- **A real hub** on a PC, updated from v0.11.0: encrypted in 8 s at the first start. A copy of it was compared before: 27 tables, equal row counts.
- **A v0.11.0 hub in Docker** (the published image): it encrypted at the first start with the new image, and the devices synced without pairing. After restoring a backup from before a device was removed, the device stayed out. v0.11.0 refused the encrypted data, and ran again on a restored backup with every entry.
- **All keys gone,** as after reinstalling Windows, in the demo app: the recovery key typed once opened the PC's database, and the hub opened by itself. It took 25 s the first time and 3 s when repeated; the cause of the slow one wasn't found.
- **Not tried:** a real power cut (simulated ones only, [ADR-0045](../decisions/0045-encrypted-hub-data-folder.md#power-cuts-measured-2027-01-01)), and *not enough free space* in the app itself (covered by tests).

## Done when

- A search of the hub's folder for text from the demo's entries finds nothing, while it runs and after it stops.
- A hub with the 50,000-entry demo converts with equal counts and checksums, and devices sync with no pairing.
- A crash at each step of the conversion ends with a working hub and all rows.
- With the key removed from Credential Manager, the recovery key opens the hub's data.
- Starting, syncing and Ask stay within 20% of v0.11.0 on the 50,000-entry demo.
- The review's findings are fixed or listed.

## Not in this version

- End-to-end encryption from the hub itself: it has to read entries to search and organize them.
- Hiding file names and sizes. They are Postgres' own numbers and say nothing about the entries except how many there are.
- Encrypting a Postgres server's files.
