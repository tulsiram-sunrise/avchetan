# Back up and restore

Your data is already stored in more than one place: every device keeps a full copy, and the hub or server keeps one too. Backups protect you against mistakes and broken disks. Exports give you your data in plain files that you can open without Avchetan.

## Your recovery key

From v0.6.0 your backups and exports are encrypted, so that a copied backup folder or a lost USB drive gives nobody your entries. The **recovery key** opens them. It is one key for all your devices:

- **The first device makes it:** the PC that runs your hub, the first PC you pair with a cloud server, or a device you use on its own. Avchetan shows it once, full screen. Click **Copy** (Windows keeps it out of the clipboard history) or **Save as a file**, put it somewhere safe and away from that device, then click **I've saved it**. A password manager is a good place, or a printout kept with your papers. On the phone, tap **Save as a file**, or press and hold the key to copy it.
- **Other devices get it when they pair:** the pairing code carries it, encrypted so that your hub can't read it ([Pair your phone](pair-your-phone.md)). A PC you pair with a cloud or Docker server by its setup secret asks for it instead: on Days it says **Enter your recovery key on this PC**. Copy it from a device that has it, or paste the whole file you saved, under **Settings → Your data → Recovery key**.
- **See it again:** **Settings → Your data → Show recovery key** on the PC, **More → Your data → Show recovery key** on the phone. Windows Hello (on the phone, your fingerprint, face or screen lock) checks it's you first, if you have one set up.

Anyone with the key can open your encrypted backups and exports, so don't share it or post it. If you lose every device **and** the key, encrypted backups can't be opened by anyone, including you, so keep the key somewhere other than your devices.

The key looks like `AGE-SECRET-KEY-1` followed by 58 letters and digits, shown in groups of five. It's a standard [age](https://age-encryption.org) key, so the saved file also works with the free `age` tool, without Avchetan.

## Automatic backups

- **Windows:** Avchetan copies its database once a day while it runs; the last 7 copies are kept. **Settings → Your data** shows the latest one. **Open backups folder** opens it (`%APPDATA%\app.avchetan\backups`), and **Back up now** makes a fresh copy for today.
- **Android:** the app copies its database once a day when you open it; the last 7 are kept. **More → Your data** shows the latest one and has **Back up now**. These copies live in the app's private storage, so uninstalling the app removes them too. Export from time to time as well (below).
- **Home Hub:** the hub saves a snapshot of its data folder once a day; the last 7 are kept. They go in `pglite-backups` next to the `pglite-data` folder, or in the `hub-backups` volume if the hub runs in Docker.
- **Cloud server:** a nightly database dump (`pg_dump`), set up as part of the cloud guide.

Tip: copy the backups folder to an external drive or a cloud-synced folder (OneDrive, Google Drive) now and then. Don't point a sync tool at `%APPDATA%\app.avchetan` itself (see [database_unavailable](troubleshooting.md#database_unavailable)).

## Export your data

- **Windows:** **Settings → Your data → Export everything**. Avchetan makes a new folder under `Documents\Avchetan exports`, and **Open exports folder** opens it.
- **Android:** **More → Your data → Export everything**, then choose a folder (for example *Downloads*) and tap **Use this folder**. Avchetan makes a new folder there.

Each export folder holds:

- `avchetan-export.json`: every entry and everything organized from it (activities, tasks, tags, people and places, categories, projects), plus your Ask history and the corrections you made.
- One `.csv` file per kind of data, which opens in Excel or Google Sheets.

Deleted entries, settings and API keys are never included.

## Restore

- **A device broke or was replaced:** install Avchetan on the new device and pair it ([Pair your phone](pair-your-phone.md)). Everything downloads from the hub or server.
- **The hub inside Avchetan:** open **Settings → Hub & sync → Home Hub on this PC → Hub backups**, choose a day and click **Restore…**, then confirm. The hub stops, its current data is kept beside it (renamed `pglite-data-before-restore-…`), the backup goes back in, and the hub starts again. Your devices notice and send it everything they hold, so entries made since that day come back too. **Open backups folder** shows the files.
- **The hub's data was lost:** start an empty hub and pair your devices again. They upload everything they hold. To get the hub's own state back too (its token, its device list, its search index), restore a snapshot:
  1. Stop the hub.
  2. Rename the `pglite-data` folder, for example to `pglite-data-old`.
  3. In the `avchetan-code` folder, run `pnpm --filter @avchetan/server restore:hub apps/server/pglite-backups/hub-2026-11-03.tar.gz`, using the name of the snapshot you want.
  4. Start the hub. Devices keep their pairing, since the token comes back with the snapshot. Each device notices the hub was restored and sends it everything it holds once, so entries made after the snapshot come back too.
- **Put one device back to an earlier day:** not built in yet. A backup file is a normal SQLite database, so any SQLite viewer (such as *DB Browser for SQLite*) can open it to look something up.
