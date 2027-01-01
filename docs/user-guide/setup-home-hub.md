# Setup: Home Hub (your PC + your phone, free and private)

**Goal:** your PC stores your data and runs the AI, and your phone syncs with it. No monthly cost; with local AI models nothing leaves your home.

**You need:**
- A Windows PC that is on most of the day. A graphics card with 8 GB or more of memory makes the AI fast; without one it still works, just slower.
- The free [Ollama](https://ollama.com) app installed on the PC.
- An Android phone on the same Wi-Fi (for setup).

No terminal is needed: Avchetan runs the hub itself and walks you through the rest.

## Part 1 — Set up the hub on your PC

1. Install [Ollama](https://ollama.com/download) and open it once. It runs in the background afterwards.
2. Download the Avchetan installer (the file ending in `windows-x64-setup.exe`) from the [GitHub Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest), and run it. If Windows says **Windows protected your PC**, click **More info**, then **Run anyway**: the installer isn't signed with a certificate yet ([why, and how to check the file](install-and-update.md#windows)).
3. Avchetan opens on **Choose a look**; pick one or click **Next**. Then, on **Welcome to Avchetan**, choose **Home Hub on this PC**. If you set Avchetan up before, open **Settings** (tray icon → **Preferences**) and find **Home Hub on this PC** instead.
4. Under **AI models for the hub**, choose the set that fits your PC, for example **Ollama on your PC (no graphics card)**. If you turn the hub off and on again later, your set is still chosen.

![Home Hub on this PC, off, with its checklist, the AI models for the hub, the Turn on the hub button and the Check for new versions box](images/setup-home-hub-turn-on.png)
5. If you ran a hub before (from a terminal or Docker) and want to keep its entries, click **Use data from a hub I ran before…** and choose its `pglite-data` folder. If that hub's data is encrypted (from v0.11.1), Avchetan may ask for the recovery key it was used with. Phones paired with it keep syncing.
6. Click **Turn on the hub**. The first start takes about 15 seconds while it sets up its database; then it says **Running on port 8787**. If another program already uses that port, click **Use another port** ([hub_port_in_use](troubleshooting.md#hub_port_in_use)); **Port** under the status changes it later.
7. Work down the checklist until every line has a ✓:
   - **Ollama needs models** — click **Download them** and wait. It's a few GB.
   - **Your network is set as Public** — click **Open network settings** and set your home network to **Private**.
   - **Windows' firewall blocks phones** — click **Allow phones to connect**, then **Yes** when Windows asks.
   - **Your hub's data isn't encrypted yet** (from v0.11.1) — save your [recovery key](backup-and-restore.md#your-recovery-key) when Avchetan shows it, then click **Encrypt now**, or leave it: it happens by itself the next time the hub starts.
   - **Tailscale** is optional, for syncing away from home ([Tailscale](remote-access-tailscale.md)).

![The running hub's checklist: every needed line ticked (Tailscale is optional), ending with A phone is paired](images/setup-home-hub-checklist.png)

The hub runs whenever Avchetan is open, including when only its tray icon is showing, and starts again with it. If it stops unexpectedly, Avchetan starts it again.

The hub also organizes the entries you type on this PC and answers its questions, unless you chose a model for this PC itself before turning it on. To change it later, open **Settings → AI → AI models** and choose **This PC** or **My hub** under **Who organizes your entries?** and **Who answers your questions?** ([AI models](ai-models.md#let-your-hub-organize-a-phones-entries)).

## Part 2 — Connect your phone

The checklist's last line says **No phone is paired with the hub yet**. Click **Pair a phone or PC** there, and on the phone open **More → Sync → Scan pairing code** (on a new phone: **Connect to my hub or server**, then **Scan the pairing code**). When the phone has synced, the line says **A phone is paired**, with its name and when it last synced. Details: [Pair your phone](pair-your-phone.md).

The code works once, for 10 minutes: make a new one for each phone.

Optional: **Turn on the app lock** above **Finish** locks Avchetan with Windows Hello ([app lock](app-lock.md)). **Check for new versions** below it is on: untick it if you don't want Avchetan to ask GitHub for the latest version number once a day. Then click **Finish**. If you finish while the hub is still off, the button says **Finish without the hub**: turn it on later in **Settings → Hub & sync → Home Hub on this PC**.

## Check it worked

1. On the phone, add an entry: `Slept 7 hours, felt rested`.
2. It shows on the PC too, organized: within a minute or so on a PC without a graphics card.
3. On the phone, ask: `? how did I sleep this week`. The answer comes from your PC.

## Good to know

- **PC off or asleep?** The phone keeps working and saves everything. It syncs as soon as it can reach the PC again.
- **Away from home?** Set up [Tailscale](remote-access-tailscale.md) (free) to sync from anywhere.
- **The phone can't find the PC on an office or hotel network?** Turn on [Let my phone find this PC over Bluetooth](#let-your-phone-find-the-pc-over-bluetooth).
- **Backups** of the hub run every night automatically ([details](backup-and-restore.md)).
- **Is the data on the PC safe?** From v0.11.1 the hub encrypts its files, so a copied folder or a disk taken out of the PC shows nothing without your PC's key or your recovery key ([details](backup-and-restore.md#your-hubs-data-is-encrypted)). Anyone signed in to your Windows account can still open Avchetan: lock the PC when you leave it, and turn on the [app lock](app-lock.md).
- **Encrypt the whole disk too,** if your PC can: Windows **Settings → Privacy & security → Device encryption**, or **BitLocker** on Windows Pro. It covers everything else on the PC. Windows gives you a recovery key of its own for that: save it as well. It isn't your Avchetan recovery key.
- **Mixing in cloud AI:** you can still use a paid AI provider for some tasks ([AI models](ai-models.md)).

## Let your phone find the PC over Bluetooth

From v0.10.1. Some networks, such as offices and hotels, stop your phone from finding the PC when its address changes. The PC can then tell your phone its address over Bluetooth:

1. On the PC, turn on Bluetooth in Windows' settings.
2. In Avchetan, open **Settings → Hub & sync** and, under **Home Hub on this PC**, tick **Let my phone find this PC over Bluetooth**. It's off to start with, and shown while the hub runs, on PCs whose Bluetooth can broadcast.
3. The PC now shows itself for **5 minutes**, and again each time Avchetan starts or the PC gets a new address. Click **Show this PC to my phone** to do it at any other time.

Then, on the phone (Android 12 or newer):

1. Turn on Bluetooth, and open **More → Sync**.
2. Tap **Find my PC nearby**. The first time, Android asks to let Avchetan find **nearby devices**: allow it. Avchetan uses it only for this search, never for your location.
3. It looks for up to 10 seconds, says **Found your PC**, and syncs. The phone remembers the address.

The button is also in the note on **Today** when entries have waited a day for the hub.

The PC sends only its local address and a code that changes every 15 minutes, never entries or keys. Your phone uses the address only after your hub proves there that it is yours.

Bluetooth only gives the address. The phone and the PC must still be able to reach each other: if the Wi-Fi keeps devices apart, connect the PC to your phone's hotspot, or use [Tailscale](remote-access-tailscale.md).

## Search by meaning

The hub can find entries by what they mean, not only the words in them, so Ask can answer `when did my knee hurt` from an entry that says "stiff leg". It needs a search model in Ollama on the PC, about 640 MB. The hub's Ollama model sets include one (`qwen3-embedding:0.6b`), so **Download them** in the checklist gets it too.

For a hub you [run from a terminal](#run-the-hub-from-a-terminal-instead) or [with Docker](#run-the-hub-on-a-home-server-instead-docker):

1. Run `ollama pull qwen3-embedding:0.6b` once.
2. Set `EMBEDDING_PROVIDER=ollama` and `EMBEDDING_MODEL=qwen3-embedding:0.6b`: in the `.env` file for a hub run from a terminal, or the same way as the other settings for Docker. Then start the hub again.

The first start goes through all your existing entries, about 0.2 seconds each on a processor. After that each new entry is ready for search a few seconds after it syncs. Private entries are only searchable with a model on your own PC, like this one.

## Common problems

| Problem | Fix |
|---|---|
| **Ollama isn't running on this PC** | Open the Ollama app once, then click **Check again**. |
| Phone can't connect | Both devices must be on the same Wi-Fi. Check that every line of the hub's checklist has a ✓, or run **Settings → General → Setup check**. For a hub run from a terminal, see [Let your phone reach the PC](#let-your-phone-reach-the-pc). |
| Entries stay "pending" on the phone | The phone can't reach the hub. They are processed automatically once it can. After a day, **Today** shows a note saying since when; pull **Today** down to try again. |
| Answers are slow | Choose a smaller model set for the hub, or choose **This PC** and a model for this device in **Settings → AI → AI models**. |

More: [Troubleshooting](troubleshooting.md).

## Run the hub from a terminal instead

For developers, or to run the hub without the desktop app. It needs [Git](https://git-scm.com/download/win), [Node.js](https://nodejs.org) 24 or newer and **PowerShell**, once, for about 30 minutes.

### Download the AI models

Install [Ollama](https://ollama.com/download) and open it once. In PowerShell, run:

```powershell
ollama pull granite4.2:3b
ollama pull granite4.2:8b
ollama pull qwen3-embedding:0.6b
```

They take about 8 GB of disk in total. The small one organizes entries, the larger one answers questions, and the last one makes [search by meaning](#search-by-meaning) work. Without a graphics card they still work: organizing an entry takes about 30 seconds and an answer one to two minutes (Avchetan waits up to 6 minutes for an answer from a model on your PC). Avchetan asks Ollama to keep a model loaded for 30 minutes after it was last used, so entries written in one sitting are quick; the first entry after a long pause can take 2–3 minutes while Ollama loads the model again. A loaded model uses memory (about 11 GB for the larger one), which Ollama frees after those 30 minutes.

### Get Avchetan

```powershell
git clone https://github.com/tulsiram-sunrise/avchetan.git
cd avchetan\avchetan-code
npm install -g pnpm
pnpm install
```

### Tell the hub which models to use

1. Run `copy apps\server\.env.example apps\server\.env`, then `notepad apps\server\.env`.
2. Fill in these lines, leave the rest as they are, and save:

   ```
   EXTRACTION_PROVIDER=ollama
   EXTRACTION_MODEL=granite4.2:3b
   ANALYSIS_PROVIDER=ollama
   ANALYSIS_MODEL=granite4.2:8b
   EMBEDDING_PROVIDER=ollama
   EMBEDDING_MODEL=qwen3-embedding:0.6b
   ```

The `.env` file holds no secrets, unless you add a cloud AI key to it. Never share it if you do.

### Start the hub

```powershell
pnpm --filter @avchetan/server start:hub
```

On the first start it makes your **setup secret** and saves it in `apps\server\sync-token.txt` (it is never shown in the window, whose text can end up in screenshots). Open that file, copy the secret somewhere safe, then delete the file. It also makes the hub's own key, `apps\server\hub-secret-key.txt`: **don't delete that one**. Your devices recognize the hub by it, and a hub with a new key has to be paired with every device again. To choose the setup secret yourself, put `SYNC_TOKEN=` and a random text of at least 32 characters into the `.env` file before the first start. Each start also shows the **server key**, the line `hub public key` with a 43-character `key`: it isn't secret, and you need it to pair your PC. The hub is ready when it shows `listening`. Keep the window open; closing it stops the hub.

If Windows asks whether to allow **Node.js** on networks, tick **Private networks** only, untick **Public networks**, and click **Allow**.

### Let your phone reach the PC

1. Open Windows **Settings → Network & internet → Wi-Fi**, click your home network, and set **Network profile type** to **Private**. Do this only for your home network.
2. Open PowerShell **as administrator** (right-click → **Run as administrator**) and run:

   ```powershell
   New-NetFirewallRule -DisplayName "Avchetan hub" -Direction Inbound -Protocol TCP -LocalPort 8787 -Profile Private -Action Allow
   ```

   This allows only the hub's port, and only on private networks, so other people on a café or office Wi-Fi can't reach it.

If you ever clicked **Cancel** when Windows asked about Node.js, Windows added a rule that blocks it: open **Windows Defender Firewall → Advanced settings → Inbound Rules**, and delete the **Node.js** rules with a red block sign.

### Connect the PC's app, then your phone

1. In Avchetan on the PC, open **Settings → Hub & sync → Sync**. Enter `http://127.0.0.1:8787`, the server key and the setup secret, and click **Pair this PC** ([details](pair-your-phone.md#a-pc-with-a-hub-in-docker-or-in-the-cloud)).
2. Pair your phone: [Pair your phone](pair-your-phone.md).
3. On the phone, open **More → AI models** and set both **Who organizes your entries?** and **Who answers your questions?** to **My hub** ([AI models](ai-models.md#let-your-hub-answer-a-phones-questions)).

After a restart, open PowerShell in the `avchetan\avchetan-code` folder and run `pnpm --filter @avchetan/server start:hub` again. The setup secret and the key stay the same. Your data is in `apps\server\pglite-data`, and a snapshot is saved each day in `apps\server\pglite-backups` ([Back up and restore](backup-and-restore.md)).

### Encrypt a hub run from a terminal

The hub's data isn't encrypted here until you say where to keep its key, because next to the data the key would protect nothing. From v0.11.1:

1. Choose a place apart from the hub's folder, such as another disk or your own user folder.
2. Add a line with a file name there to `apps\server\.env`, for example `HUB_DATA_KEY_FILE=C:\Users\<you>\avchetan-hub-data-key.txt`. The file doesn't have to exist: the hub makes it.
3. Once one of your devices has your [recovery key](backup-and-restore.md#your-recovery-key), stop the hub (**Ctrl+C**) and start it again. Its log says *hub data encrypted*.

Keep that file. If it is lost, your recovery key opens the data ([hub_data_needs_recovery_key](troubleshooting.md#hub_data_needs_recovery_key)).

## Run the hub on a home server instead (Docker)

For a machine that is always on, such as a home server or a second PC, without the desktop app. This needs [Docker](https://docs.docker.com/get-started/get-docker/) and a terminal.

1. Download the Avchetan source code from the project's GitHub page and open a terminal in its `avchetan-code` folder.
2. Run `docker compose -f deploy/home-hub/compose.yml up -d --build`. The first build takes a few minutes.

   To have the hub organize entries for your phone with [Ollama](https://ollama.com) on the same machine, start it like this instead, with a model you have downloaded in Ollama: `EXTRACTION_PROVIDER=ollama EXTRACTION_MODEL=<model name> docker compose -f deploy/home-hub/compose.yml up -d --build`. On Windows PowerShell, run `$env:EXTRACTION_PROVIDER="ollama"; $env:EXTRACTION_MODEL="<model name>"` first, then the command without the two settings.
3. Run `docker compose -f deploy/home-hub/compose.yml exec server cat /secrets/sync-token.txt` and copy the **setup secret** somewhere safe. The hub made it on the first start and keeps it in its own `hub-secrets` volume; it is never printed in the log. The same volume holds the hub's own key (`/secrets/hub-secret-key.txt`), which your devices recognize the hub by: keep the volume, and back it up, but not in the same place as the hub's data: it also holds the key that data is encrypted with (`/secrets/hub-data-key.txt`). To choose the setup secret yourself, set `SYNC_TOKEN` (at least 32 characters) before the first start, as with the other settings above.
4. Run `docker compose -f deploy/home-hub/compose.yml logs server` and copy the **server key**: the 43 characters after `key` on the `hub public key` line. It isn't secret.
5. Pair a PC with the server's address (for example `http://192.168.1.20:8787`), the server key and the setup secret ([details](pair-your-phone.md#a-pc-with-a-hub-in-docker-or-in-the-cloud)), then pair your phone from a code on that PC ([Pair your phone](pair-your-phone.md)).

**Docker and firewalls:** a port Docker publishes (8787 here) is opened by Docker itself, past firewalls such as `ufw` on Linux: a `ufw deny 8787` doesn't block it. On a machine reachable from the internet (not just your home network), publish the port on your home address only, for example `"192.168.1.20:8787:8787"` in `deploy/home-hub/compose.yml`, or use [Tailscale](remote-access-tailscale.md).

**Encrypt the hub's data:** once a device has your [recovery key](backup-and-restore.md#your-recovery-key), run `docker compose -f deploy/home-hub/compose.yml restart`. The hub encrypts its data at that start ([details](backup-and-restore.md#your-hubs-data-is-encrypted)).

Your data stays in a Docker volume on that machine, and the hub starts again by itself after a restart. To stop it, run `docker compose -f deploy/home-hub/compose.yml down`. Don't add `-v` unless you want to delete all your synced data.
