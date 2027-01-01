# Install, update and uninstall

Avchetan is published on its **[GitHub Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest)**. It isn't in the Microsoft Store or Google Play yet. Each release has these files:

| File | For |
|---|---|
| `avchetan-v<version>-windows-x64-setup.exe` | Windows 10 or 11, 64-bit. Contains the desktop app and the Home Hub. |
| `avchetan-v<version>-android.apk` | Android phones. |
| `SHA256SUMS.txt` | Checksums, to check that a download is complete and unchanged. |

The setup guides ([one device](setup-standalone.md), [Home Hub](setup-home-hub.md), [pair your phone](pair-your-phone.md)) say which file to use and when.

## Windows

1. Download the file ending in `windows-x64-setup.exe` and open it.
2. If Windows says **Windows protected your PC**, click **More info**, then **Run anyway**. Windows shows this warning for programs that aren't signed with a code-signing certificate yet, and Avchetan's installer isn't signed yet. If you want to be sure the file is the real one, [check it](#check-a-download) first.
3. The installer needs no administrator rights. It installs Avchetan for your Windows account only.

## Android

1. On the phone, open the [Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest) in the browser and download the file ending in `android.apk`.
2. Open the downloaded file. Android asks you to allow the browser to install apps: tap **Settings**, turn on **Allow from this source**, and go back.
3. If Google Play Protect warns that the app is unknown, tap **More details**, then **Install anyway**. Play Protect warns about any app that isn't from Google Play.

You only allow installing from the browser once. You can turn it off again afterwards in Android's settings, under **Apps → Special app access → Install unknown apps**.

## Check a download

This is optional. Checking proves that the file you downloaded is the one the release built.

**Windows installer.** Download `SHA256SUMS.txt` from the same release. In PowerShell, in your Downloads folder, run:

```powershell
Get-FileHash .\avchetan-v0.1.0-windows-x64-setup.exe
```

Use your file's name. The long `Hash` it prints must match the line for that file in `SHA256SUMS.txt`. Capital and small letters don't matter. If it doesn't match, delete the file and download it again.

**Android app.** Every Avchetan APK is signed with the same key. Its certificate's SHA-256 fingerprint is:

```
1f:a7:be:42:a5:fe:02:16:af:c2:37:93:9c:00:3c:79:86:34:3c:ce:80:92:45:2f:49:d3:03:d3:e3:7c:9d:cc
```

After the first install, Android checks this for you: it refuses to install an update signed with a different key. To check the first download, compare its checksum the same way (`Get-FileHash` on a PC, or `sha256sum` on Linux), or, if you have the Android SDK, run `apksigner verify --print-certs` on the file.

## Update

*Since v0.10.0*, Avchetan asks GitHub once a day whether there is a newer version. If there is, a line at the top of **Today** says so, for example *Avchetan 0.10.1 is out*: **Download** opens its page on GitHub, **How to update** opens this page, and **Not now** hides the line until the next version. **Settings → General → About** on Windows and **More → About** on Android say it too, and have the switch **Check for new versions**, which is on until you turn it off. Avchetan never downloads or installs anything by itself, and the check [sends nothing about you](privacy.md#what-leaves-your-device-and-only-if-you-set-it-up). If a check fails, for example because you are offline, it tries again the next day.

To install a new version:

- **Windows:** quit Avchetan (right-click its icon in the taskbar's notification area → **Quit Avchetan**), download the new installer and run it. Your entries and settings stay.
- **Android:** download the new APK and open it. Android installs it over the old one, and your entries and settings stay.

Update every device that syncs together to the same version. Your version is shown in **Settings → General → About** on Windows and at the bottom of **More** and in **More → About** on Android (from v0.9.0, the last tab: **More**, **All** or **Library**).

### Updating to v0.12.0

Nothing needs pairing again. New: [Plan my day](day-planner.md) makes a timetable from what you have to do and when you are free. Also new: **Undo** for a deleted entry or activity, red buttons for what deletes, and **Ask** under **More** in every phone layout. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. An older hub doesn't know day plans: a device keeps them, shows *… changes wait for your hub. Update your hub.*, and sends them as soon as the hub is updated. Reading your words with **My hub** also needs the new hub ([hub_outdated](troubleshooting.md#hub_outdated)); planning by hand doesn't.
2. **Then each device.** A device still on v0.11.1 keeps syncing, but doesn't show plans until you update it.

**Some entries are organized again, once.** Earlier versions could file something you did on a past weekday when the same entry named a deadline, as in *Met Priya, slides by Monday*. Each device looks for those entries at its first start and organizes them again in the background. What you changed by hand stays as it is.

### Updating to v0.11.1

Nothing needs pairing again. New: the hub [encrypts its data on the disk](backup-and-restore.md#your-hubs-data-is-encrypted), and on Android a box at the top of **More** [finds any page or setting](capture-on-android.md). Also, a device you removed now stays removed when you restore a hub backup.

1. **Check that you have your recovery key saved** somewhere other than the hub's PC ([Your recovery key](backup-and-restore.md#your-recovery-key)). It is the way back into the hub's data if Windows is reinstalled.
2. **The hub on a PC:** quit Avchetan and install the update as usual. At the first start the hub makes a backup and encrypts its data by itself, from a few seconds to a few minutes; **Settings → Hub & sync** shows *Encrypting your hub's data…*, then *Your hub's data on this PC is encrypted*. Your devices keep working and sync afterwards. It needs free space for a second copy of the data. If that is missing, or anything else goes wrong, the hub runs on its data as before and says what to do.
3. **A hub in Docker:** in the folder you cloned, run `git pull`, then the same `docker compose … up -d --build` command you started the hub with. It encrypts its data at that start if one of your devices has a recovery key. Then copy its keys somewhere apart from the data, since they now include the key to it: `docker compose -f deploy/home-hub/compose.yml cp server:/secrets ./avchetan-hub-secrets`, and move that folder to a safe place, such as a USB drive.
4. **A hub run from the source** stays unencrypted unless you [give its key a place](setup-home-hub.md#encrypt-a-hub-run-from-a-terminal). If you changed `BACKUP_DIR` or a key file's setting, it must not point inside the hub's data folder: the hub won't start until you move it ([server_settings_invalid](troubleshooting.md#server_settings_invalid)).
5. **A cloud server:** pull the new image or deploy again. Its database isn't changed.
6. **Then each device.** A device still on v0.11.0 keeps syncing as before.

**Going back to v0.11.0:** a hub from before v0.11.1 doesn't start on encrypted data. If you must go back, install the old version and restore the backup the hub made just before it encrypted ([Restore](backup-and-restore.md#restore)). Your devices then send it everything they hold.

If you kept data from before an earlier restore, it stays readable: delete it under **Settings → Hub & sync → Home Hub on this PC → Hub backups** once you don't need it.

### Updating to v0.11.0

Nothing needs pairing again, and nothing changes until you teach something. New: [your own commands and shortcuts](teach-avchetan.md), taught on the PC and used on both. Also fixed: on a PC with no network at all, saving an entry waited for the network to come back. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.10.2 or older doesn't know what you taught: the PC keeps it, shows *… changes wait for your hub. Update your hub.*, and sends it as soon as the hub is updated. Teaching in your own words with **My hub** also needs the new hub ([hub_outdated](troubleshooting.md#hub_outdated)); making one by hand doesn't.
2. **Then each device.** A device still on v0.10.2 keeps syncing, but doesn't show or run what you taught until you update it. Until then `gym` typed there is a normal entry, which the AI organizes.

### Updating to v0.10.2

Nothing needs pairing again. New: screen time older than 90 days takes about half the space on your devices and hub, because [each app's hours become one total per day](screen-time.md#the-screen-time-card-on-today), and [deleted screen time](privacy.md#screen-time) is removed for good. Totals, late time and trends stay the same. An archived category can be [restored](capture-on-windows.md#see-what-was-organized). Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.10.1 or older doesn't know the daily totals: the device keeps them, shows *… changes wait for your hub. Update your hub.*, and sends them as soon as the hub is updated. Until then your other devices don't show those old days.
2. **Then each device.** A device still on v0.10.1 keeps syncing, but days older than 90 days look empty there until you update it. Nothing is lost.
3. **Look at your devices:** on a PC, **Settings → Hub & sync → Sync → Devices** now says when a device hasn't synced for 90 days. [Remove it](pair-your-phone.md) if you no longer use it.

### Updating to v0.10.1

Nothing needs pairing again, and nothing changes until you use it. New: [goals for your screen time](screen-time.md#goals), [time you didn't log](daily-brief.md) under the daily brief, [help with browser time](screen-time.md#browser-time) on the PC, and [Find my PC over Bluetooth](setup-home-hub.md#let-your-phone-find-the-pc-over-bluetooth). With the [app lock](app-lock.md) on, reminders no longer name the task or the chores. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.10.0 or older doesn't know goals: the device keeps them, shows *… changes wait for your hub. Update your hub.*, and sends them as soon as the hub is updated. Nothing is lost, and everything else keeps syncing.
2. **Then each device.** A device still on v0.10.0 keeps syncing, but doesn't show goals or notify about them until you update it. They appear then.
3. **If you use screen time on the PC,** know that Avchetan now notes the minutes a browser spends on a short list of work sites, such as GitHub, on that PC only and for 7 days. To stop it, untick **Settings → Screen time → Suggest projects for browser time**.

### Updating to v0.10.0

Nothing needs pairing again. The phone's [screen time](screen-time.md#on-the-phone) stays off until you turn it on, and **Check for new versions** is on until you turn it off ([Update](#update)). New: the phone's own screen time beside the PC's, app icons, [the Screen time widget](screen-time.md#the-screen-time-widget), and a line on **Today** when a newer version is out. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.9.1 or older takes the phone's screen time but holds back the app icons: the device keeps them, shows *… changes wait for your hub. Update your hub.*, and sends them as soon as the hub is updated. Nothing is lost, and everything else keeps syncing.
2. **Then each device.** A device still on v0.9.1 keeps syncing. It adds the phone's time to the day's total, but doesn't show the phone's part, the bars for each hour or the icons until you update it.
3. **Then, on the phone,** open **Today** and answer *See your phone's screen time too?* It counts from the moment you turn it on.

### Updating to v0.9.1

Nothing needs pairing again, and everything looks as before until you change it: Comfortable spacing and your theme's own colours. New in [Appearance](appearance.md): your own colours, Compact spacing and a sample day; on Android the Quick capture widget becomes a card with today's numbers (make it two rows tall to see them), and you can swipe sideways on Today to change the day. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.9.0 already syncs your colours. A hub on v0.8.1 or older holds them back, as it does the theme: the device keeps them and sends them once the hub is updated.
2. **Then each device.** A device still on v0.9.0 keeps syncing and shows the theme's own colours until you update it; a category's colour shows there already.

### Updating to v0.9.0

Nothing needs pairing again, and the pages look as before: you start on the **Classic** theme. Some names and places change at once: **Days** is now **Today** on both, the PC's menu has a search box at the top and a new order (Today, Tasks, Routines, People, Review, Trends, Screen time, Projects, Tags, Categories), and Screen time has its own page. Pick a new look in [Appearance](appearance.md). Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.8.1 or older holds back the theme you pick: the device keeps it, shows *1 change waits for your hub. Update your hub.*, and sends it as soon as the hub is updated. Nothing is lost, and everything else keeps syncing.
2. **Then each device.** A device on v0.8.1 keeps syncing and keeps its old look until you update it.

### Updating to v0.8.1

Nothing needs pairing again, and your window rules keep working. Where several rules match one window, the [most specific one](capture-on-windows.md) now gives the project. Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.8.0 still takes screen time from a PC on v0.8.1, but drops the [folder names](screen-time.md) under each app. The PC keeps its own; your other devices don't see them for those hours, even after the hub updates.
2. **Then each device.** A phone on v0.8.0 shows the card without folder names, and its **Assign to project** gives the whole app. Time it moves loses its folder name.

### Updating to v0.8.0

Nothing needs pairing again, and [screen time](screen-time.md) stays off until you [turn it on](screen-time.md#turn-it-on). Update in this order:

1. **The hub first**, if it runs in Docker or on your cloud server (pull the new image or deploy again). A hub on the PC's desktop app updates with it. A hub on v0.7.0 refuses screen time from a PC on v0.8.0: after ten tries the PC shows *Changes keep failing to sync*, and that screen time stays on the PC.
2. **Then each device.** A phone on v0.7.0 keeps syncing and simply doesn't show the PC's screen time until you update it.

### Updating to v0.7.0

Nothing needs pairing again. Update in this order:

1. **The hub first:** the PC whose desktop app runs it, or your hub in Docker or your cloud server (pull the new image or deploy again). A hub on v0.6.0 can't take a [new recovery key](backup-and-restore.md#make-a-new-recovery-key), and a device on v0.6.0 can't take its copy of one: it asks you to enter the key instead.
2. **Then each device.**
3. **Hub in Docker only:** in the folder you cloned, run `git pull`, then the same `docker compose … up -d --build` command you started the hub with. The new `compose.yml` adds a `/device` volume where the hub keeps its working copy (`server-device.db`), so it starts in a moment instead of reading everything again. Without it the hub works as before.

### Updating to v0.6.0

v0.6.0 gives each device its own key, and everything a device and your hub send each other is encrypted with it. A hub on v0.6.0 no longer talks to devices on v0.5, so update in this order:

1. **The hub first:** the PC whose desktop app runs it, or your hub in Docker or your cloud server (pull the new image or deploy again).
2. **Then each device.** The PC that runs the hub pairs with it by itself.
3. **Then pair each other device again**, once ([Pair your phone](pair-your-phone.md#coming-from-v05)). Until it is paired, a device says *Avchetan now gives each device its own key. Pair this device again.*, and a device still on v0.5 says to update. Nothing is lost: entries wait on each device and sync once it is paired.
4. **Hub in Docker or the cloud only: change its setup secret.** Before v0.6.0 that secret, `SYNC_TOKEN`, was the token every device kept and sent, unencrypted on your home Wi-Fi. Once every device is paired again, put a new random value in `SYNC_TOKEN` (at least 32 characters, for example from `openssl rand -base64 32`) and restart the server. Paired devices keep working; the old token can then pair nothing ([secret_leaked](troubleshooting.md#secret_leaked)). With the hub built into the desktop app there is nothing to do: it makes a new setup secret each time it starts.

## Uninstall

- **Windows:** **Settings → Apps → Installed apps**, find **Avchetan**, then **⋯ → Uninstall**. The uninstaller asks whether to delete the app's data as well. Leave that unticked to keep your entries for a later install. The keys Avchetan saved (this PC's sync key, its database key, the hub's keys, your recovery key and any API keys) stay in Windows' Credential Manager under `app.avchetan`. Keep them while you keep the data: the database is encrypted, and without its key a later install asks for your [recovery key](backup-and-restore.md#this-pcs-database-is-encrypted). Remove them there only if you won't install Avchetan again.
- **Android:** press and hold the Avchetan icon, then **Uninstall**. This deletes everything the app stored on the phone. If the phone syncs with a hub or server, let it sync first. The entries come back when you install and pair again.

The Home Hub's data on the PC is stored with the app's data, so deleting the app's data deletes the hub's copy of every device's entries. [Export or back up](backup-and-restore.md) first if you aren't sure.
