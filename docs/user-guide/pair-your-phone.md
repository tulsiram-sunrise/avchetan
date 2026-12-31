# Pair your phone

**Goal:** connect the Avchetan phone app, or another PC, to your hub (or cloud server) with a one-time pairing code.

The PC must already be connected to the hub (in Home Hub mode, the hub runs on that PC).

1. On the PC: open Avchetan → **Settings → Hub & sync → Sync → Pair a phone or PC**. A code appears.

![Settings → Hub & sync → Sync on the PC showing a pairing code (blurred here: a code works once, but only for its 10 minutes)](images/pair-your-phone-code.png)
2. On the phone: install Avchetan from the [GitHub Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest) (download the `.apk` file, open it, and allow installing from your browser when Android asks; [step by step](install-and-update.md#android)). Open it, tap **Connect to my hub or server**, then **Scan the pairing code**. On a phone already set up, go to **More → Sync → Scan pairing code**. Allow the camera when Android asks.
3. Point the camera at the code. The phone checks that the hub at each address is really yours (it proves it holds the key in the code), makes its own key, and starts syncing. It says **Paired with your hub** when it's done.

   The code works **once, for 10 minutes**: make a new one for each phone. Everything the phone and your hub send each other is encrypted with the phone's own key, at home or away, so no token travels on your Wi-Fi. The code also brings your [recovery key](backup-and-restore.md#your-recovery-key) to the phone, encrypted so that the hub can't read it.
4. Choose how the phone uses AI. The welcome screen offers **Use the hub's AI (recommended)** right after pairing; later, it's in **More → AI models**:

![The phone's Your phone is paired screen offering Use the hub's AI (recommended)](images/pair-your-phone-hub-ai.png)
   - **My hub** (recommended for Home Hub), for organizing entries and for answering questions: your PC does the work. The phone needs no AI keys.
   - **This phone**: choose a provider and paste an API key.
5. On the PC, click **Hide the code**.

If the phone says it couldn't reach the hub, check that both are on the same Wi-Fi and that Windows lets the hub through its firewall, then tap **Scan again**.

**Can't scan** (the camera is off, or the code won't read)? On the PC, click **Copy as text** under the code and send the text to the phone your own way: a message to yourself, or an email to yourself. On the phone, tap **Can't scan? Paste the code instead** (on a new phone: **Paste a code instead**), paste it and tap **Pair this phone**. The text works the same way as the picture: once, within its 10 minutes. Anyone who gets it within those 10 minutes could pair instead of you, so don't post it anywhere others can read.

## Coming from v0.5

Since v0.6.0 each device pairs with its own key instead of the shared sync token. After updating, **update the hub's PC first**, then each device, then pair each device again: show a new code on a paired PC and scan it, or paste it on another PC. Until then the device says *Avchetan now gives each device its own key. Pair this device again.* Nothing is lost: entries wait on the device and sync once it is paired. The PC that runs the hub in its desktop app pairs with it by itself, and its hub checklist says **A phone needs to pair again** until each phone has. Step by step: [pair_again](troubleshooting.md#pair_again).

## A PC with a hub in Docker or in the cloud

A PC pairs with a hub in Docker or a cloud server using three things from where the server was set up: its **address**, its **server key** and its **setup secret** ([Home Hub without the desktop app](setup-home-hub.md), [cloud setup](setup-cloud.md)). On the PC, open **Settings → Hub & sync → Sync**, fill in the three, turn on **Trust this home network** for an `http://` address on your Wi-Fi, and click **Pair this PC**. The PC checks that the server holds that key before it sends the secret. Phones then pair from a code on that PC. The first PC you pair this way makes your [recovery key](backup-and-restore.md#your-recovery-key) and shows it once; a later one asks you to enter it, so pairing it with a code from a paired PC (below) is quicker.

## A second PC

A second PC pairs with a code from a PC that is already paired with the hub, carried over as text, since PCs usually can't scan.

1. On the paired PC: **Settings → Hub & sync → Sync → Pair a phone or PC**, then **Copy as text**.
2. Get the text to the second PC your own way (a message or an email to yourself, a USB stick) within 10 minutes.
3. On the second PC: **Settings → Hub & sync → Sync**. Paste the code under **Pair with a code** and click **Pair this PC**. It checks the hub the way a phone does, makes its own key, takes your [recovery key](backup-and-restore.md#your-recovery-key) from the code, and starts syncing.

The copied text is kept out of Windows' clipboard history, since it carries your recovery key for those 10 minutes, and Avchetan clears the clipboard a minute after you copy it: paste it into your message straight away.

If it says it couldn't reach the hub, check that both PCs are on the same network and that Windows on the hub's PC lets the hub through its firewall, then make a new code.

After that, a change made on one device shows on the other within about half a minute. The phone sends its changes when you leave the app, and fetches new ones as soon as you open it.

**Stopped syncing after the PC restarted?** Your router may have given the PC a new address. On your home Wi-Fi the phone usually finds it by itself. On a network that prevents that, such as an office's, [let the phone find the PC over Bluetooth](setup-home-hub.md#let-your-phone-find-the-pc-over-bluetooth) (from v0.10.1). Otherwise pair again: show the code on the PC and scan it on the phone. It replaces the old address. To stop this happening, reserve the PC's address in your router's settings (often called *DHCP reservation*).

## Remove a device

On a PC paired with your hub, open **Settings → Hub & sync → Sync → Devices → Show devices**. It lists every paired phone and PC, with when it paired and when it last synced. **Remove** one you no longer use, or one that was lost or stolen: the hub refuses it at once, and the other devices keep working. The removed device keeps what is on it and shows *This device was removed from your hub. Pair it again to sync.* To bring it back, pair it again ([details](troubleshooting.md#device_removed)). If screen time was deleted on another device while it was away, that time goes from this one too after it syncs (from v0.10.2).

From v0.10.2, a device that hasn't synced for 90 days says so in the list. Nothing is wrong with your data, but the hub keeps old deleted screen time until every device has heard of the deletion, so a phone you no longer use makes it keep that for good. Remove it if you no longer use it; if you do, open Avchetan on it and let it sync.

### If a device was lost or stolen

Removing it stops it syncing, so it sees nothing new from then on. It still holds what it had, protected by its own lock ([app lock](app-lock.md), and Android's or Windows' encryption), and it still holds your [recovery key](backup-and-restore.md#your-recovery-key). From v0.7.0 you replace that key at the same time:

1. On a PC paired with your hub, **Remove** the device as above, straight away. Before clicking **Remove**, tick **Was it lost or stolen? Also make a new recovery key.** (It is never ticked for you: a phone you replaced isn't lost.)
2. Windows Hello checks it's you, if you have it set up. Avchetan makes a new key and shows it once, full screen: save it as you did the first one ([Make a new recovery key](backup-and-restore.md#make-a-new-recovery-key)), then click **I've saved it**.
3. Your other devices get the new key the next time they sync, without you typing it. The removed device gets nothing.
4. Keep your backup folder and exports somewhere the lost device can't reach: not a cloud folder it was signed in to. If it was signed in to one (OneDrive, Google Drive), change that account's password and sign the device out there. Backups and exports made **before** the new key still open with the old one, which the lost device holds.
5. If the device still ran v0.5 and your hub runs in Docker or the cloud, change the server's setup secret (`SYNC_TOKEN`): a v0.5 device keeps the old shared token, which is that secret ([secret_leaked](troubleshooting.md#secret_leaked)).

If you later restore a hub backup from before you removed it, check that the device is still removed ([Restore](backup-and-restore.md#restore)).

If you forgot the tick, make the new key afterwards: **Settings → Your data → Make a new recovery key…** does the same.

## Check it worked

On the phone, **More → Sync** says **Up to date.**, and your existing entries appear.

With a long history the first download takes a few minutes (50,000 entries took under 5 minutes in our test). **Today** shows *Downloading your history… 12,000 of 50,000* with a bar; you can keep using the app meanwhile, and older days fill in as they arrive. If the phone loses Wi-Fi or you close the app, the download goes on from where it stopped next time.

## Changed on two devices

If you change the same thing on the phone and on your PC before they sync (say, you move a task's due date on the phone while offline and rename it on the PC), the change made last wins on both, as before. The device whose change lost now tells you: **Today** and **Tasks** show *Changed on two devices* with the task, entry, activity or routine, and what differs (*on this phone* and *kept from the other device*).

- **Keep this one** puts this device's version back. It syncs like any edit and wins on every device.
- **Keep the other** keeps the version that won and hides the notice.

Only changes you made by hand count, and only fields you can see (marking a task done on both devices shows nothing). The notice goes away by itself if you edit the same thing again. It appears on the device that synced **second**: if the device that changed it first had already synced, its change is replaced without a notice, as before.

**An entry's words** work a little differently. Editing an entry's words saves a new version of the entry, so if you edit the same entry on both devices before they sync, both versions are kept side by side, and both devices show *Changed on two devices* with the two texts (*Words*). **Keep this one** deletes the other version, with what was organized from it, on every device; **Keep the other** deletes this device's version. Pick on one device only: the notice on the other device goes away once they sync.

## Notes

- The code works once, for 10 minutes, so a photo of an old code can't add a device. Still, don't share one while it is on screen or before you've used it.
- To pair another phone or PC, make a new code and repeat these steps.
- For syncing away from home, set up [Tailscale](remote-access-tailscale.md) **before** pairing, so the QR code includes your Tailscale address too. (Or pair again afterwards.)
- With Avchetan closed, the phone checks in the background about every 15 minutes. It sends new entries, gets other devices' changes at most once an hour, and organizes entries only when its AI model answers. When it can't reach your PC (you're out, no Tailscale), it waits quietly and catches up once you're back, so it doesn't drain your battery.
