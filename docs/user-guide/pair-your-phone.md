# Pair your phone

**Goal:** connect the Avchetan phone app to your hub (or cloud server) by scanning a QR code.

The PC must already be connected to the hub (in Home Hub mode, the hub runs on that PC).

1. On the PC: open Avchetan → **Settings → Hub & sync → Sync → Pair a phone**. A code appears.

![Settings → Hub & sync → Sync on the PC showing a pairing code (blurred here: a code works once, but only for its 10 minutes)](images/pair-your-phone-code.png)
2. On the phone: install Avchetan from the [GitHub Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest) (download the `.apk` file, open it, and allow installing from your browser when Android asks; [step by step](install-and-update.md#android)). Open it, tap **Connect to my hub or server**, then **Scan the pairing code**. On a phone already set up, go to **More → Sync → Scan pairing code**. Allow the camera when Android asks.
3. Point the camera at the code. The phone checks that the hub at each address is really yours (it proves it holds the key in the code), makes its own key, and starts syncing. It says **Paired with your hub** when it's done.

   The code works **once, for 10 minutes**: make a new one for each phone. Everything the phone and your hub send each other is encrypted with the phone's own key, at home or away, so no token travels on your Wi-Fi.
4. Choose how the phone uses AI. The welcome screen offers **Use the hub's AI (recommended)** right after pairing; later, it's in **More → AI models**:

![The phone's Your phone is paired screen offering Use the hub's AI (recommended)](images/pair-your-phone-hub-ai.png)
   - **My hub** (recommended for Home Hub), for organizing entries and for answering questions: your PC does the work. The phone needs no AI keys.
   - **This phone**: choose a provider and paste an API key.
5. On the PC, click **Hide the code**.

If the phone says it couldn't reach the hub, check that both are on the same Wi-Fi and that Windows lets the hub through its firewall, then tap **Scan again**.

## Coming from v0.5

Since v0.6.0 each device pairs with its own key instead of the shared sync token. After updating, **update the hub's PC first**, then each device, then pair each device again: show a new code on the PC and scan it. Until then the device says *Your hub doesn't know this device. Pair it again.* Nothing is lost: entries wait on the device and sync once it is paired.

## A PC with a hub in Docker or in the cloud

A PC pairs with a hub in Docker or a cloud server using three things from where the server was set up: its **address**, its **server key** and its **setup secret** ([Home Hub without the desktop app](setup-home-hub.md), [cloud setup](setup-cloud.md)). On the PC, open **Settings → Hub & sync → Sync**, fill in the three, turn on **Trust this home network** for an `http://` address on your Wi-Fi, and click **Pair this PC**. The PC checks that the server holds that key before it sends the secret. Phones then pair from a code on that PC.

Pairing a second PC with a hub that runs inside the desktop app comes in a later update.

After that, a change made on one device shows on the other within about half a minute. The phone sends its changes when you leave the app, and fetches new ones as soon as you open it.

**Stopped syncing after the PC restarted?** Your router may have given the PC a new address. Pair again: show the code on the PC and scan it on the phone. It replaces the old address. To stop this happening, reserve the PC's address in your router's settings (often called *DHCP reservation*).

## Check it worked

On the phone, **More → Sync** says **Up to date.**, and your existing entries appear.

With a long history the first download takes a few minutes (50,000 entries took under 5 minutes in our test). **Days** shows *Downloading your history… 12,000 of 50,000* with a bar; you can keep using the app meanwhile, and older days fill in as they arrive. If the phone loses Wi-Fi or you close the app, the download goes on from where it stopped next time.

## Changed on two devices

If you change the same thing on the phone and on your PC before they sync (say, you move a task's due date on the phone while offline and rename it on the PC), the change made last wins on both, as before. The device whose change lost now tells you: **Days** and **Tasks** show *Changed on two devices* with the task, entry, activity or routine, and what differs (*on this phone* and *kept from the other device*).

- **Keep this one** puts this device's version back. It syncs like any edit and wins on every device.
- **Keep the other** keeps the version that won and hides the notice.

Only changes you made by hand count, and only fields you can see (marking a task done on both devices shows nothing). The notice goes away by itself if you edit the same thing again. It appears on the device that synced **second**: if the device that changed it first had already synced, its change is replaced without a notice, as before.

**An entry's words** work a little differently. Editing an entry's words saves a new version of the entry, so if you edit the same entry on both devices before they sync, both versions are kept side by side, and both devices show *Changed on two devices* with the two texts (*Words*). **Keep this one** deletes the other version, with what was organized from it, on every device; **Keep the other** deletes this device's version. Pick on one device only: the notice on the other device goes away once they sync.

## Notes

- The code works once, for 10 minutes, so a photo of an old code can't add a device. Still, don't share one while it is on screen.
- To pair another phone, repeat these steps.
- For syncing away from home, set up [Tailscale](remote-access-tailscale.md) **before** pairing, so the QR code includes your Tailscale address too. (Or pair again afterwards.)
- With Avchetan closed, the phone checks in the background about every 15 minutes. It sends new entries, gets other devices' changes at most once an hour, and organizes entries only when its AI model answers. When it can't reach your PC (you're out, no Tailscale), it waits quietly and catches up once you're back, so it doesn't drain your battery.
