# Back up and restore

Your data is already stored in more than one place: every device keeps a full copy, and the hub or server keeps one too. Backups protect you against mistakes and broken disks. Exports give you your data in files that you can open without Avchetan.

## Your recovery key

From v0.6.0 your backups and exports are encrypted, so that a copied backup folder or a lost USB drive gives nobody your entries. The **recovery key** opens them. It is one key for all your devices:

- **The first device makes it:** the PC that runs your hub, the first PC you pair with a cloud server, or a device you use on its own. Avchetan shows it once, full screen. Click **Copy** (Windows keeps it out of the clipboard history, and Avchetan clears the clipboard after a minute) or **Save as a file**, put it somewhere safe and away from that device, then click **I've saved it**. A password manager is a good place, or a printout kept with your papers. On the phone, **Save your recovery key** on **Today** opens it (from v0.12.0) and stays there until you have saved it: tap **Save as a file**, or press and hold the key to copy it.
- **Other devices get it when they pair:** the pairing code carries it, encrypted so that your hub can't read it ([Pair your phone](pair-your-phone.md)). A PC you pair with a cloud or Docker server by its setup secret asks for it instead: on Today it says **Enter your recovery key on this PC**. Copy it from a device that has it, or paste the whole file you saved, under **Settings → Your data → Recovery key**.
- **See it again:** **Settings → Your data → Show recovery key** on the PC, **More → Your data → Show recovery key** on the phone. Windows Hello (on the phone, your fingerprint, face or screen lock) checks it's you first, if you have one set up.

Anyone with the key can open your encrypted backups and exports, so don't share it or post it. If you lose every device **and** the key, encrypted backups can't be opened by anyone, including you, so keep the key somewhere other than your devices.

The key looks like `AGE-SECRET-KEY-PQ-1` followed by 58 letters and digits, shown in groups of five. It's a standard [age](https://age-encryption.org) key of the post-quantum kind, so backups made today stay closed even to a future quantum computer, and the saved file also works with the free `age` tool (version 1.3 or later), without Avchetan.

### Make a new recovery key

Make a new key if a device that had it was lost or stolen, or someone else saw it. On a PC, open **Settings → Your data → Make a new recovery key…**, read what happens and click **Make a new key**. (**Remove** on the Devices list offers the same when a device was lost or stolen: [details](pair-your-phone.md#if-a-device-was-lost-or-stolen).) Windows Hello checks it's you first, if you have it set up.

- The new key is shown once, full screen, like the first one: **Copy** or **Save as a file**, put it somewhere safe, then **I've saved it**.
- **Your other devices get it the next time they sync**, encrypted to each device's own key on the way, so your hub can't read it, and with a proof made from the old key, so your hub can't slip them a key of its own. A device you removed gets nothing. A device that was offline while you made two new keys in a row asks for the key instead (on Today, *Enter your recovery key*): copy it from Settings → Your data on this PC. A phone can't make a new key; only a PC can, paired with your hub or used on its own.
- **New backups and exports use the new key at once.** Older ones stay locked with the old key: every device keeps the old key so Avchetan can still open them, and the old backups are deleted as new ones are made (7 are kept). Keep your saved old key too, marked as old: restoring a hub snapshot by hand or opening a backup with the `age` tool ([Restore](#restore)) needs the key it was made with. After about a week the backups made with it are gone; keep it longer only while you still need an export you saved elsewhere.
- If the hub can't be reached, nothing changes and the PC says why; try again once it's back ([recovery_key_devices_changed](troubleshooting.md#recovery_key_devices_changed) if a device paired meanwhile).

## Automatic backups

Every backup is encrypted to your [recovery key](#your-recovery-key) and checked by opening it before an older one is deleted. A device that doesn't have the key yet makes no backup until it gets it, and **Your data** says so ([backup_needs_recovery_key](troubleshooting.md#backup_needs_recovery_key)). Backups made before v0.6.0 aren't encrypted; they stay until newer ones replace them.

Each file is named after the device that made it and the day, such as `avchetan-pc-3f9a-2026-12-04.db.age` (`pc` or `phone`, then four letters and digits from the device's ID), so several devices can save to one folder without mixing up their copies. Backups named by the day alone (`avchetan-2026-12-04.db.age`) come from before; they are kept and age out like the others.

- **Windows:** Avchetan copies its database once a day while it runs; the last 7 copies are kept. **Settings → Your data** shows the latest one. **Open backups folder** opens it (`%APPDATA%\app.avchetan\backups`), and **Back up now** makes a fresh copy for today.
- **Android:** the app copies its database once a day when you open it; the last 7 are kept. **More → Your data** shows the latest one and has **Back up now**. These copies live in the app's private storage, so uninstalling the app removes them too: also save them to a folder outside the app ([below](#also-save-backups-to-a-folder)).
- **Home Hub:** the hub saves a snapshot of its data folder once a day (`hub-2026-12-04.tar.gz.age`); the last 7 are kept. They go in `pglite-backups` next to the `pglite-data` folder, or in the `hub-backups` volume if the hub runs in Docker. The hub keeps only your key's public half: enough to lock a backup, never to open one.
- **Cloud server on your own machine (Docker Compose):** the server makes a database dump once a day (`avchetan-2026-12-04.sql.gz.age`) in the `server-backups` volume; the last 7 are kept. **Render and Supabase:** no dumps, since Render's disk is wiped on every deploy ([why](setup-cloud.md#part-2--the-server-render)); your devices' own copies and backups cover it.

### Also save backups to a folder

A copy on the same disk doesn't help if that disk breaks or the phone is reset. Each device can also save its backups to a folder you choose: a OneDrive or Google Drive folder, a USB drive, or on Android a folder such as *Documents*. It's off until you pick one.

- **Windows:** **Settings → Your data → Also save backups to…**, then choose the folder.
- **Android:** **More → Your data → Also save backups to…**, then choose the folder and tap **Use this folder**.

Today's backup is copied there straight away, then each new one; the last 7 are kept there too. They're the same encrypted files, so a cloud folder never sees your entries, and only your recovery key opens them. Each device writes and deletes only its own backup files there (`avchetan-pc-3f9a-….db.age`), so your PC and phone can share one folder; nothing else in it is touched, and a file dated in the future (from a clock that was wrong) is never taken for the newest. **Stop saving there** stops the copies and leaves the ones already saved.

If the folder goes away (a USB drive unplugged, a folder renamed), the backup is still made on the device, and **Your data** says so with the fix ([backup_folder_missing](troubleshooting.md#backup_folder_missing)). There is no popup.

Don't point a sync tool at `%APPDATA%\app.avchetan` itself (see [database_unavailable](troubleshooting.md#database_unavailable)); choose a folder here instead.

## Export your data

**Export everything** asks each time how to save it:

- **Encrypted ZIP (recommended):** one `.zip` file whose password is your [recovery key](#your-recovery-key). It needs the key on that device; until it has one, only plain files can be made ([export_needs_recovery_key](troubleshooting.md#export_needs_recovery_key)).
- **Plain files:** a folder of ordinary files, after a warning that anyone who gets the folder can read everything in it. Use it only when the files stay with you, and delete them when you're done.

Where it goes:

- **Windows:** **Settings → Your data → Export everything**, then choose. The ZIP (`avchetan-export-2026-12-06-101500.zip`) or the folder goes in `Documents\Avchetan exports`, and **Open exports folder** opens it.
- **Android:** **More → Your data → Export everything**, choose, then choose a folder (for example *Downloads*) and tap **Use this folder**.

### Open an encrypted export

The ZIP is locked with AES-256, which **Windows' own ZIP viewer can't open** (it may list the files inside, but fails when you open or extract them). Use [7-Zip](https://www.7-zip.org), which is free:

1. Install 7-Zip, then right-click the ZIP → **7-Zip → Extract Here** (on Windows 11, under **Show more options**).
2. When it asks for the password, paste your recovery key exactly as it is in the file you saved: the line starting `AGE-SECRET-KEY-PQ-1`, with no spaces. If you copy it from **Show recovery key** or type it from a printout, leave out the spaces between the groups and type every letter in capitals.
3. What comes out are plain files: anyone can read them, so delete them when you're done.

On a Mac, *Keka* opens it; on Android, an app that reads AES ZIPs, such as *ZArchiver*.

Inside the ZIP, or in a plain export's folder:

- `avchetan-export.json`: every entry and everything organized from it (activities, tasks, tags, people and places, categories, projects), the [commands and shortcuts you taught](teach-avchetan.md), plus your Ask history and the corrections you made.
- One `.csv` file per kind of data, which opens in Excel or Google Sheets.

Deleted entries, settings and API keys are never included.

## This PC's database is encrypted

From v0.6.0 the database Avchetan keeps on a PC (`%APPDATA%\app.avchetan\avchetan.db`) is encrypted, so a copied disk or a stolen laptop gives nobody your entries. You don't type anything for it: its key is kept in Windows Credential Manager, and a copy of that key, encrypted to your [recovery key](#your-recovery-key), is kept next to it (`avchetan.db.key.age`).

- **When it happens:** at the first start after the PC has your recovery key, usually the second start after you install or update. Avchetan makes a backup first, encrypts a copy of the database, checks that the copy holds every entry, and only then removes the unencrypted file. On a large database the first start shows **Opening your data…** for a moment. If anything goes wrong, it keeps using the unencrypted file and tries again at the next start ([database_encrypt_failed](troubleshooting.md#database_encrypt_failed)).
- **Check it:** **Settings → Your data** says *This PC's database is encrypted*, or why it isn't yet.
- **After Windows is reinstalled,** or when you copy the `app.avchetan` folder to a new PC, the key is no longer in Credential Manager. Avchetan shows **This PC's data is locked** and asks for your recovery key once ([database_needs_recovery_key](troubleshooting.md#database_needs_recovery_key)). Copy `avchetan.db.key.age` together with `avchetan.db`.
- **Phones** don't need this: Android already encrypts the app's storage. **The hub on a PC** encrypts its own data too, see [below](#your-hubs-data-is-encrypted). A server's Postgres database isn't encrypted by Avchetan.

## Your hub's data is encrypted

From v0.11.1 the hub inside Avchetan encrypts its data folder (`%APPDATA%\app.avchetan\hub\pglite-data`) in the same way. You don't type anything for it: the key is in Windows Credential Manager, and a copy of it, encrypted to your [recovery key](#your-recovery-key), is in the folder (`data-key.json`).

- **When it happens:** the first time the hub starts after the update, once you have a recovery key. A new hub does it at its second start, or when you click **Encrypt now**. The hub makes a backup first, encrypts a copy, checks that the copy holds everything, and only then deletes the readable files. It takes from a few seconds to a few minutes, and needs free space for a second copy. Your devices keep their entries and sync afterwards.
- **Check it:** **Settings → Hub & sync** says *Your hub's data on this PC is encrypted*, or why it isn't yet and what to do ([hub_encrypt_failed](troubleshooting.md#hub_encrypt_failed), [hub_encrypt_no_space](troubleshooting.md#hub_encrypt_no_space)).
- **After Windows is reinstalled,** Avchetan opens the hub's data by itself once this PC has your recovery key again. Otherwise **Settings → Hub & sync** says *Your hub's data is locked* and asks for it ([hub_data_needs_recovery_key](troubleshooting.md#hub_data_needs_recovery_key)).
- **The hub's working copy,** next to the folder, is encrypted too (`server-device.db.encrypted`). The hub makes it again by itself, so it needs no backup. Right after the update the hub reads everything once more, and answers questions fully when it is done: under a minute for 50,000 entries.
- **Going back to an older version:** a hub from before v0.11.1 refuses to start on encrypted data. Restore one of its backups with that version instead.
- **A hub in Docker** does the same with its `hub-data` volume. Its key is in the `hub-secrets` volume, so keep a copy of the two apart. After you make your recovery key, restart the hub once: `docker compose -f deploy/home-hub/compose.yml restart`. Its log then says *hub data encrypted*. If the key is lost, [one command](troubleshooting.md#hub_data_needs_recovery_key) puts it back.
- **What it doesn't cover:** someone signed in to your Windows account, whoever takes the whole Docker machine (its key is on it too), and parts of the deleted readable files that an SSD may keep for a while. Turn on Windows Device Encryption or BitLocker as well ([Home Hub](setup-home-hub.md)).

## Restore

- **A device broke or was replaced:** install Avchetan on the new device and pair it ([Pair your phone](pair-your-phone.md)). Everything downloads from the hub or server.
- **Windows was reinstalled, or you moved your PC's folder to a new PC:** start Avchetan, and when it says **This PC's data is locked**, paste your recovery key and choose **Open my data** ([details](#this-pcs-database-is-encrypted)).
- **The hub inside Avchetan:** open **Settings → Hub & sync → Home Hub on this PC → Hub backups**, choose a day and click **Restore…**, then confirm. An encrypted backup opens with the recovery key this PC holds (if it has none, enter it under **Settings → Your data** first). The hub stops, its current data is kept beside it (renamed `pglite-data-before-restore-…`), the backup goes back in, and the hub starts again. Kept data is listed under **Data kept from before a restore** with its day and size, and stays until you click **Delete…**: one from before v0.11.1 isn't encrypted, so delete it once the hub has everything you need. Your devices notice and send it everything they hold, so entries made since that day come back too. From v0.11.1 devices you removed stay removed, and a recovery key you replaced stays replaced. **Screen time you deleted** can come back with a hub backup older than 30 days that you kept yourself (the automatic ones are kept for 7): delete it again after restoring. **Open backups folder** shows the files.
- **The hub's data was lost:** start an empty hub and pair your devices again. They upload everything they hold. To get the hub's own state back too (its list of paired devices, its search index), restore a snapshot:
  1. Stop the hub.
  2. Rename the `pglite-data` folder, for example to `pglite-data-old`.
  3. In the `avchetan-code` folder, run `pnpm --filter @avchetan/server restore:hub apps/server/pglite-backups/hub-2026-12-04.tar.gz.age "D:\Avchetan recovery key.txt"`, using the name of the snapshot you want and the file you saved your recovery key in. A snapshot from before v0.6.0 (ending in `.tar.gz`) needs no key file.
  4. Start the hub. Devices keep their pairing, since the list of paired devices comes back with the snapshot and the hub keeps its own key (a device paired after the snapshot was made pairs again). Each device notices the hub was restored and sends it everything it holds once, so entries made after the snapshot come back too.

  **If you ever removed a lost or stolen device,** check the [Devices list](pair-your-phone.md#remove-a-device) after restoring. The hub remembers removed devices and the current recovery key in a small file beside its backups (`hub-access-….json`, from v0.11.1; it holds no entries and no secret key). If you moved only the snapshot to another computer, or restored a Postgres dump by hand, that file isn't used: **Remove** the device again and [make a new recovery key](#make-a-new-recovery-key).
- **Put one device back to an earlier day:** not built in yet. To look something up in a backup, open it with the free [age](https://age-encryption.org) tool (1.3 or later) and your saved key file, for example `age -d -i "Avchetan recovery key.txt" -o avchetan-2026-12-04.db avchetan-2026-12-04.db.age`. The result is a normal SQLite database that any SQLite viewer (such as *DB Browser for SQLite*) can open. Delete that opened copy when you're done: unlike the backup, anyone can read it.
