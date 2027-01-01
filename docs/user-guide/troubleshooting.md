# Troubleshooting

Each section heading matches an error code shown in the app, so the app's **Help** links land here.

## Setup check

Start with the **Setup check**. It tests everything and tells you what to fix.

- **Windows:** **Settings → General → Setup check**, or the **Setup check** link next to a sync error.
- **Android:** **More → Setup check**, or the **Setup check** link next to a sync error.

It checks:

- **Sync:** whether each saved address of your hub or server answers, whether it knows this device's key, and whether this device's clock matches the server's. When the hub's PC got a new address (for example after joining a phone hotspot again), the check looks for the hub the way sync does and says so: *"The saved address doesn't answer"* with *"Reaches your hub at …"* needs no fixing.
- **AI:** whether the models this device uses can work: Ollama running, the model downloaded, or the API key saved. A phone that lets the hub organize or answer also sees the hub's own models, so it can tell you when Ollama has stopped on the PC, and whether the hub keeps up with organizing ([hub_not_organizing](#hub_not_organizing)).
- **Home Hub on this PC** (Windows, when the hub is on): the hub running, its models in Ollama, the network Private, the firewall rules, Tailscale, and the paired phones.

Problems come first, each with its fix and a **Help** link to its section below. Click **Check again** after fixing something.

![The Setup check on a PC running the hub: AI on this PC, Home Hub on this PC and Sync, every line ticked](images/troubleshooting-setup-check.png)

## unauthorized
**"Your hub doesn't know this device. Pair it again."** Since v0.6.0 each device signs in with its own key, made when it pairs. The hub no longer knows this device's key: the device was paired before v0.6.0 (every device pairs again once after updating), or the hub was set up again or restored from before the device paired. (A device another PC removed says so instead: [device_removed](#device_removed).) Your entries wait on the device and sync once it is paired again ([Pair your phone](pair-your-phone.md)).

On a PC running v0.6.0 or v0.7.0, this can also start suddenly in the middle of a day although nothing was paired or restored: right-click the tray icon, choose **Quit** and open Avchetan again; it signs in as before, so don’t pair again. v0.8.0 and later fix it.

## server_unreachable
**"Can't reach your hub or server."**
- Home Hub: is the PC on and is Avchetan's tray icon green? Is the phone on the same Wi-Fi (or Tailscale connected)? Is the Windows Wi-Fi network set as *Private*?
- The PC has a new address on an office or hotel network: tap **Find my PC nearby** on the phone's Sync screen ([how it works](setup-home-hub.md#let-your-phone-find-the-pc-over-bluetooth)).
- Cloud: open `https://<your-domain>/v2/health` in a browser.
- **Today shows *Not synced with your hub since …*:** entries on this device have waited a day and no sync worked in that time. Fix the connection as above; the note clears itself after the next sync. Pull **Today** down on the phone, or click **Sync now** on the PC, to try straight away.

## clock_skew
**"This device's clock is wrong"** or **"This device's clock is … minutes behind (or ahead of) the server's."** The server refuses changes stamped more than 5 minutes in its future. Turn on automatic date & time in the device settings: on Android, the Setup check's **Open date & time settings** goes there; on Windows, **Settings → Time & language → Date & time → Set time automatically**. If the device's clock is right, the server's is wrong: fix it on the hub's PC or server the same way.

## untrusted_local_network
**"Turn on Trust this home network to use this address."** The address is on your home network and uses plain `http://`. What your devices send is encrypted with their own keys either way, but anyone on that Wi-Fi can see when and how much they sync, and Avchetan talks to a plain address only where you said so. Turn on **Trust this home network** if you trust everyone on it, or connect through [Tailscale](remote-access-tailscale.md).

## insecure_server_url
**"This address needs https://."** Plain `http://` only works on this device, on a home network or through Tailscale. Anywhere else, use the server's `https://` address.

## insecure_model_url
**"This address needs https://."**, when you save an Ollama address in **AI models**. Avchetan sends your entries to that address, so plain `http://` only works on this device, on a home network or through Tailscale. For an Ollama elsewhere on the internet, put it behind `https://`, or reach it through [Tailscale](remote-access-tailscale.md).

## sync_issue
**"Changes keep failing to sync."** The server refused these changes ten times, so they're waiting and nothing is lost. Check that both devices run the same version of Avchetan, then report it if it doesn't clear.

## sync_set_aside
**"Changes from another device can't be read here. Update Avchetan on this device."** Another device sent something this version of Avchetan doesn't understand yet, usually because that device runs a newer version. Sync carries on with everything else, and the changes are kept on this device, not lost. Update Avchetan here ([install and update](install-and-update.md)) and they show up at the next sync. If every device already runs the same version, report it.

## not_configured
**"Set up Sync on this device first."** Pairing another device and asking your hub both need this device connected to a hub or server. On the PC, fill in **Settings → Hub & sync → Sync**; on the phone, use **More → Sync → Scan pairing code** ([Pair your phone](pair-your-phone.md)).

## invalid_pairing_code
**"This isn't an Avchetan pairing code."** The camera read a different QR code. **"This code is from an older Avchetan."** The PC showing the code still runs a version from before v0.6.0: update Avchetan on that PC first, then show a new code. On the PC, open **Settings → Hub & sync → Sync → Pair a phone or PC** (or the checklist in **Home Hub on this PC**) and scan the code shown there.

## wrong_server
**"A different Avchetan server answered at that address."** When pairing: the address in the pairing code now belongs to another Avchetan hub, for example after you set up a new hub on another PC that got the same address. Show the pairing code again on the PC whose hub you want, and scan that one.

**"A different server answered at this address. Pair again."** In the sync status: another server answered at your hub's saved address, so this device sent it nothing. On someone else's Wi-Fi (a café, a hotel, an office) that address can belong to another machine; sync carries on when you are back on your own network. If you replaced your hub or moved to a new server on purpose, pair this device again ([Pair your phone](pair-your-phone.md)).

## no_pairing_address
**"The hub doesn't know an address a phone can reach."** The hub found no Wi-Fi or Tailscale address on its PC. Check that the PC is connected to your home Wi-Fi (or Ethernet), then show the code again. Away from home, start Tailscale on the PC first ([Use your phone away from home](remote-access-tailscale.md)).

## device_limit
**"Your hub or server has as many devices as it takes."** A server accepts 50 devices, so a leaked setup secret can't register thousands. Each install of the app counts once, however often it is reinstalled with its data kept. Remove devices you no longer use in **Settings → Hub & sync → Sync → Devices** on a paired PC ([device_removed](#device_removed)); a removed device no longer counts.

## address_not_allowed
**"This PC only connects to the hub and AI services you set up."** Since v0.6.0 the PC app reaches only the addresses you gave it: your hub's addresses in **Settings → Hub & sync → Sync** (and the ones your hub reported), the AI services in **Settings → AI → AI models**, Ollama on this PC, the hub this app runs, and the one GitHub address that says which version is the latest. That way a bug, or something hidden in data the app reads, can't send your entries anywhere else. If you see this:
- **Your hub moved to a new address:** add it to **Server addresses** in **Settings → Hub & sync → Sync**.
- **You changed an AI service's address:** save it again in **Settings → AI → AI models**; a saved address is allowed at once.
- **Neither:** something in the app tried to reach an address you never set up. Please [report it](https://github.com/tulsiram-sunrise/avchetan/issues) with the app's log (**Settings → General → Open log folder**, see [Send a log](#send-a-log)); the log names the host, never what was sent.

## pairing_code_refused
**"This pairing code has expired or was already used. Make a new one on a paired PC."** A pairing code works once, for 10 minutes, so a photo of an old code can't add a device. Show a new code on a PC that is already paired with your hub and scan it straight away.

## pairing_code_not_allowed
**"Only a PC paired with this hub can pair a new device."** Pairing codes come from a PC, never from a phone, so a lost phone can't add a device to your hub. Make the code on a PC that syncs with this hub. If no PC is paired yet, pair one first: with the hub built into the desktop app, its own PC is paired automatically; for a hub in Docker or a cloud server, the first PC pairs with the server's setup secret.

## device_already_paired
**"This device is already paired with your hub. Remove it on a paired PC, then pair it again."** A device that is still paired proves, when it pairs again, that it holds the key it paired with, so a pairing code someone else got hold of can't take its place. This device couldn't: its key is gone, usually because Windows was reinstalled or Avchetan's data was copied from another PC.
1. On a PC that is paired with the hub, open **Settings → Hub & sync → Sync → Devices → Show devices** and **Remove** this device. Nothing on it is deleted.
2. Make a new code there (**Pair a phone or PC**) and pair this device with it ([Pair your phone](pair-your-phone.md)).

If no other PC is paired with the hub, pair this PC with the server's setup secret instead ([A PC with a hub in Docker or in the cloud](pair-your-phone.md#a-pc-with-a-hub-in-docker-or-in-the-cloud)); with the hub built into the desktop app, its own PC pairs again by itself when Avchetan starts.

## pairing_other_hub
**"This code is for a different hub. Pairing sends everything on this device to it."** This device syncs with one hub, and the code you scanned or pasted is for another. Pairing with it would send that hub every entry on this device, including private ones, so Avchetan asks first.
- **You set up a new hub yourself** (a new PC, or a cloud server instead of the hub at home): choose **Pair with the other hub**.
- **Someone sent you the code**, or you aren't sure where it came from: choose **Cancel**. Nobody needs you to pair with their hub to fix your sync. If your own sync has stopped, run the [Setup check](#setup-check) instead.

## setup_secret_refused
**"That isn't a server key. Copy it again."** The server key is the 43-character public key the server's setup guide shows; copy it whole. **"The server's setup secret doesn't match."** The first PC pairs with a hub in Docker or a cloud server using its setup secret, the `SYNC_TOKEN` value it was set up with (or, if none was set, the one the server saved in `/secrets/sync-token.txt`). Copy it again from where the server is set up, without spaces or line breaks. Only a PC can pair this way; phones pair with a code shown on a PC.

## hub_key_invalid
**"HUB_SECRET_KEY is not a key"** or **"The hub key file … is damaged"** in the hub's log. The hub's key is what every paired device checks it by, so the hub won't start with a damaged one rather than quietly make a new key. With the hub built into the desktop app, Avchetan keeps the key in Windows Credential Manager and makes it itself; if this shows there, report it. If you set `HUB_SECRET_KEY` yourself, it is either a key Avchetan made (43 characters: copy it again exactly) or at least 32 random characters, such as the value Render's **Generate** makes. Changing it gives the hub a new key, and every device then has to pair again. If the file is damaged, restore it from a copy of the server's `/secrets` folder; if there is none, delete the file, start the hub (it makes a new key) and pair every device again.

## secret_leaked
**If your setup secret leaked** (a shared `.env` file, a screenshot of the server's settings): it can pair a new PC with your server, so replace it. Paired devices keep working, since each signs in with its own key.
1. For a hub in Docker or a cloud server: put a new random `SYNC_TOKEN` (at least 32 characters, for example from `openssl rand -base64 32`) where it is set up, and restart it. With the hub built into the desktop app there is nothing to do: Avchetan makes a new setup secret each time it turns the hub on, and never shows it.
2. If you run the server yourself, look in its log for `push deletes many rows` or `sign-in failed`: they show a device deleting a lot at once, or someone trying to sign in.

**A pairing code** works once, for 10 minutes, so an old one (a photo, a code you sent yourself) can't pair anything. If someone could have used one while it was fresh, look at **Settings → Hub & sync → Sync → Devices** on a paired PC, and **Remove** any device you don't know ([device_removed](#device_removed)).

## device_removed
**"This device was removed from your hub. Pair it again to sync."** A PC paired with your hub removed this device in **Settings → Hub & sync → Sync → Devices**. The hub stopped taking this device's key at once; the other devices keep working. Nothing on this device was deleted (Avchetan never wipes a device from afar): entries made here wait on it and sync once it is paired again.
- If you removed it by mistake, or want it back: pair it again ([Pair your phone](pair-your-phone.md)). On a PC, use **Pair with a code** under the message in **Settings → Hub & sync → Sync**.
- If you didn't remove it, someone with one of your paired PCs did. Check the list of devices on that PC.

**Removing a device** (on a paired PC, **Settings → Hub & sync → Sync → Devices**): each device with its name, kind, when it paired and when it last synced. **Remove** asks first, then the hub refuses that device straight away. A lost or stolen phone keeps what was on it (protected by the app lock and Android's own encryption), but can't sync again or see anything new. A PC can't remove itself, and the hub's own server device isn't listed. The PC whose desktop app runs the hub pairs with it again by itself the next time Avchetan starts.

## device_remove_not_allowed
**"Only a PC paired with this hub can remove a device."** Like pairing codes, removing devices is done from a PC, so a lost phone can't remove your other devices. Use a PC that syncs with this hub.

## device_not_removable
**"This device can't be removed here."** The list was out of date (the device was already removed, or the hub was restored from a backup), or it was this PC itself. Close and open the list again. To stop this PC syncing, use **Disconnect** instead.

## recovery_key_not_allowed
**"Only a PC paired with this hub can make a new recovery key."** A new [recovery key](backup-and-restore.md#your-recovery-key) is made on a PC, never on a phone, so a lost phone can't replace the key your other devices use. Make it with **Settings → Your data → [Make a new recovery key…](backup-and-restore.md#make-a-new-recovery-key)** on a PC that syncs with this hub, or on a PC used on its own.

## recovery_key_not_held
**"This PC doesn't hold your recovery key yet. Enter it under Settings → Your data first."** A new [recovery key](backup-and-restore.md#make-a-new-recovery-key) reaches your other devices only with a proof made from the key they hold now, so your hub can't slip them a key of its own. A PC that doesn't hold the current key can't make that proof. Enter the key under **Settings → Your data → Recovery key** (copy it from another device, or paste the file you saved), then make the new key.

## recovery_key_devices_changed
**"A device was paired or removed while the new recovery key was being made. Try again."** The PC seals the new key for every device paired with your hub, and the hub takes it only if none is left out. A device paired or was removed in the moment between, twice. Nothing changed: your devices still use the old key. Wait until no device is being paired, then make the new key again.

## pair_again
**"Avchetan now gives each device its own key. Pair this device again."** This device synced with your hub before v0.6.0, when every device shared one sync token. Since v0.6.0 each device has its own key, made when it pairs, so it pairs once more. Nothing is lost: its entries wait on it and sync once it is paired.
1. Update Avchetan on the hub's PC (or the server) first, then on this device ([install and update](install-and-update.md#updating-to-v060)).
2. On a PC that is already paired with the hub, open **Settings → Hub & sync → Sync → Pair a phone or PC**.
3. On a phone, scan the code (**More → Sync → Scan pairing code**). On another PC, click **Copy as text** there, and paste the code here under **Pair with a code**. The PC whose desktop app runs the hub pairs with it by itself. A PC whose hub runs in Docker or the cloud pairs with the server's address, key and setup secret ([details](pair-your-phone.md#a-pc-with-a-hub-in-docker-or-in-the-cloud)).

## protocol_unsupported
**"This app and your hub or server are different versions. Update the older one."** Install the latest Avchetan on every device, and update the server if you run one yourself. Your entries wait on each device until they can sync.

## rate_limited
**"Your hub is busy. Avchetan tries again in a minute."** The hub is taking more requests than it can check at once; nothing is lost. **"Your hub got too many requests from this device."** The hub accepts 60 requests a minute from one device, and 600 downloads of changes (so a new phone can fetch a long history). Avchetan waits and tries again by itself, going on from where it stopped; nothing is lost. If it keeps happening, quit and restart Avchetan on that device.

## server_error
**"Your hub or server answered with an error"**, **"Your hub or server sent something unexpected"**, **"Your hub or server didn't accept the request"** or **"Your hub or server can't reach its database."**
- Check that every device and the server run the same version of Avchetan.
- Home Hub: open **Settings → Hub & sync → Home Hub on this PC → Recent hub log** on the PC for the reason.
- Cloud: open the server's log, and `https://<your-domain>/v2/health` in a browser.
- Your changes wait on the device and sync once the server answers normally.

## ask_unavailable
**"Your hub can't answer questions right now."** The hub has just started, or has no model for answering. Wait a minute and ask again. If it keeps failing, open the Setup check: it shows whether the hub's Ollama runs and has its models. You can also let this device answer with its own model in **AI models**.

## brief_unavailable
**"Your hub can't make the brief right now."** This device leaves the daily brief to the hub, and the hub has just started or has no model for answering. Wait a minute and press **Make the brief now** (or **Try again**) again. If it keeps failing, open the Setup check: it shows whether the hub's Ollama runs and has its models. You can also let this device make the brief with its own model: choose **This PC** or **This phone** under **Who answers your questions?** in **AI models**.

## command_unavailable
**"Your hub can't read commands right now."** You typed a command after `/` that needs the AI to read it, and the hub has just started or has no model for answering. The commands themselves (`/done`, `/brief`, `/sync`, `/undo`) still work when typed exactly. Wait a minute and try again, or open the Setup check to see the hub's models. You can also let this PC read commands with its own model under **Who answers your questions?** in **Settings → AI → AI models**.

## hub_outdated
**"Your hub needs an update to do this."** This device is newer than the hub it syncs with, and the hub doesn't know this feature yet (for example reading a command for a PC set to **My hub**). Update Avchetan on the PC that runs the hub, the same way as any device ([Install, update and uninstall](install-and-update.md#update)); a hub you run from a terminal or Docker needs its new version too. Until then, choose **This PC** under **Who answers your questions?** in **Settings → AI → AI models**.

**"Changes wait for your hub. Update your hub."** The same cause, seen in sync: the hub doesn't know some of what this device sends yet, for example screen time from a PC on v0.8.0 to a hub on v0.7.0. Sync carries on with everything else, and those changes wait on this device: nothing is lost, and they don't count as failed tries. Update the hub as above; at the first sync after that, they go out.

## command_unknown
**"Couldn't read this as a command."** You typed something after `/` that isn't one of the commands (`/done`, `/brief`, `/sync`, `/undo`), and the AI couldn't map it to one either. Type `/` alone to see the list. To save an entry that starts with `/`, begin it with `//` ([Commands](commands.md)).

## command_no_match
**"No open task matches …"** `/done` looks for an open task containing the words you typed. Check the spelling, use a word from the task's title (the start of a word is enough, like `plumb` for "plumber"), or find the task in **Tasks**. A task that's already done can't match.

## recipe_name_taken
**"That name is already used. Choose another, or edit the one you have"**, **"You already taught that name"** or **"Avchetan has a command with that name."** Two commands can't share a name, and neither can two shortcuts; a command and a shortcut can. Choose another name, or find the one you have in **Settings → Capture box → Taught** and press **Edit**. If it isn't in the list, you may have just deleted it (it goes for good after 10 seconds: wait, then save again), or another device made it: press **Sync now**. The names of [Avchetan's own commands](commands.md#the-commands) can't be used for yours.

## recipe_needs_update
**"Update Avchetan … to use …"** You taught this command on a device with a newer version of Avchetan, and it has a step this device doesn't know yet. It never runs in part. [Update Avchetan](install-and-update.md) here and it works; nothing needs to be taught again.

## recipe_failed
**"… didn't work, so nothing was changed."** One step of a command you taught couldn't be done, and the changes made before it were taken back. Try it again. If the message says it *stopped partway*, type `/undo` in the capture box to take back what it did.

## teach_not_possible
**"Avchetan can't …"** You asked with `/teach` for something Avchetan has no step for, such as sending a message, a timer, running at a set time, or changing many tasks at once. Nothing was made. Ask for less, using [the steps a command can have](teach-avchetan.md#what-a-step-can-do), in up to 500 characters. If the AI misread you, say it in other words or make it by hand with **Make a command…** or **Make a shortcut…**.

## teach_needs_model
**"Teaching in your own words needs a model."** No AI model is set on this PC, or your hub has none for answering. Choose one in **Settings → AI → AI models**. Or make the command or shortcut by hand in **Settings → Capture box → Taught**: that needs no AI, and neither does using it afterwards.

## plan_needs_model
**"Reading your words needs a model."** No AI model is set on this device, or your hub has none for answering. Choose one in **Settings → AI → AI models** (on the phone, **More → AI models**). Or plan without AI: on **Plan my day**, add things one by one, tick your due tasks and set your free hours. Everything except reading a sentence works that way ([Plan my day](day-planner.md)).

## plan_nothing_found
**"No thing to do and no free time in this."** The AI found nothing to plan in what you typed. Your words stay in the box. Name what you want to do, and when you are free if you like: `free 10 to 6: report 2h, gym, call the bank`. Up to 500 characters are read at once; add the rest afterwards, or one by one. There are more [examples to copy](day-planner.md#examples-to-copy).

## search_unavailable
**"Your hub can't search by meaning right now."** The hub's search model isn't set up or didn't answer, often because Ollama isn't running on the hub's PC. Ask still works, searching by words instead. Open the Setup check to see which model is missing.

## llm_auth
**"The provider rejected the API key"** or **"No API key is set for this provider."** Paste the key again in **Settings → AI → AI models** and click **Test**. Your entries wait safely and are organized once the key works.

## llm_rate_limit
**"The provider is rate limiting requests."** Normal on a free plan. Your entries wait and are organized automatically; nothing is lost. If you often reach the limit, check your provider's usage page.

## llm_unavailable
**"The model could not be reached"**, **"took too long to answer"**, **"was interrupted too many times"**, **"is not downloaded in Ollama"**, **"The provider doesn't offer this model"** or **"The provider is overloaded right now."**
- A note in brackets, such as *HTTP 503*, is what the provider answered. With no note, the request got no answer at all, so check your connection.
- Interrupted: the phone stopped the app while it was working. Open the entry and tap **Organize now**. If this keeps happening, let Avchetan run in the background in your phone's battery settings.
- Ollama: is the Ollama app running in the tray?
- Model not downloaded: see [model_missing](#model_missing), then click **Test** again.
- Took too long: a large model on a PC without a graphics card can be slow. Try a smaller model. If your PC has a graphics card, check that Ollama uses it: in a terminal, `ollama ps` should show `GPU` under PROCESSOR, not `100% CPU`. If it says `100% CPU`, open **Device Manager → Display adapters**; a card with a warning sign (for example *Code 43*) is turned off by Windows. Reinstall its driver from the PC maker's support page. Until then everything still works, just more slowly. An online model that thinks before answering can also take longer than the 20 seconds allowed for organizing an entry; pick a faster one (a "flash" or "lite" model).
- On the phone, an entry that says *"Taking longer than usual, trying again at …"* in grey isn't a problem: the first try timed out, often while the hub's PC loaded its model, and Avchetan tries again by itself. Only a red message on an entry means it stopped trying.
- Doesn't offer this model: the model name is mistyped, retired, or not available on your account. Copy the exact name from the provider's model list into **Model**, then click **Test**.
- Overloaded: the provider is busy. Avchetan tries again by itself later.
- Cloud provider: possibly a temporary outage. Entries are retried automatically.

## llm_invalid_output
**"The model returned an unusable answer."** Avchetan tries again by itself. If an entry keeps failing, try a larger model in **Settings → AI → AI models**.

## llm_refused
**"The model returned no answer."** The provider declined this entry or sent back nothing. Avchetan won't retry it by itself, as the answer would likely be the same. Your entry is still saved.

## llm_context_overflow
**"The request is too long for this model."** The entry and the instructions Avchetan sends with it don't fit in what the model can read at once. Avchetan first tries again with shorter instructions by itself. If an entry still fails, split it into shorter entries, or choose a model that reads longer text in **Settings → AI → AI models**.

## llm_no_credit
**"The provider account has no credit left."** OpenAI and Anthropic charge per use, and your account's balance or monthly limit has run out. Add credit or raise the limit on the billing page of the provider's website, then click **Test** in **Settings → AI → AI models**. Until then your entries wait safely. To keep going for free, choose Groq or Ollama instead.

## hotkey_unavailable
**"The shortcut is used by another app."** Choose another shortcut in **Settings → Capture box → Shortcut** (or, for the clipboard shortcut, **Settings → Capture box → Clipboard snap**).

## app_lock_unavailable
**"This device has no screen lock Avchetan can use. Set one up first."** The [app lock](app-lock.md) unlocks with the device's own lock, and there is none.
- **PC:** set up a Windows Hello PIN in **Windows Settings → Accounts → Sign-in options → PIN (Windows Hello)**, then turn the lock on in **Settings → Privacy → App lock**.
- **Phone:** set a screen lock in Android's **Settings → Security → Screen lock**, then turn the lock on under **More → App lock**.

If the lock was on and you removed the device's lock, Avchetan turned the app lock off and said so. Set the device's lock up again, then turn the app lock back on.

## mic_unavailable
**"No microphone found. Plug one in, or pick one in Settings → Voice."** Avchetan couldn't open a microphone for [voice](voice.md). Plug one in (or turn on the laptop's), then try again. If you have several, pick the one you talk into in **Settings → Voice → Microphone** and press **Test**: the bar should move when you speak. On Windows, also check **Settings → System → Sound → Input**.

## mic_permission_denied
**"The microphone is blocked for Avchetan."**
- **Windows:** open **Settings → Privacy & security → Microphone**, turn on **Microphone access** and **Let desktop apps access your microphone**, then try again.
- **Android:** long-press the Avchetan icon → **App info → Permissions → Microphone → Allow only while using the app**.

## speech_model_missing
**"Voice needs a speech model. Download one in Settings → Voice."** The PC turns speech into text with a Whisper model that runs on your PC, and none is downloaded yet. Open **Settings → Voice**, choose a model and press **Download** (about 150 MB; once). See [Voice](voice.md#on-the-pc).

## speech_model_download_failed
**"The speech model didn't download. Check your connection and try again"** or **"Couldn't delete the speech model. Restart Avchetan and try again."** The download stopped, or the file didn't match its checksum, so Avchetan threw it away. Check your internet connection and press **Download** again; it starts from the beginning. If deleting failed, quit Avchetan from the tray, start it again and press **Delete** again.

## speech_offline_unavailable
**"This phone can't recognise speech offline in that language yet."** Avchetan uses your phone's own speech recognition and never sends your voice to Google's servers, so the language has to be on the phone. Open Android **Settings**, search for **On-device speech recognition** (or **Offline speech recognition**), and download **Hindi (India)** or **English (India)**, whichever you chose in **More → Voice**. Some phones have no on-device recognition at all; there, type instead. See [Voice](voice.md#on-the-phone).

## speech_unsupported_cpu
**"This PC's processor is too old for voice. Typing still works."** The PC's speech model needs a processor from about 2013 or later (one with AVX2, which nearly every Intel Core and AMD Ryzen has). Older and some low-power processors don't have it. Everything else in Avchetan works; on such a PC, use voice on your phone instead ([Voice](voice.md#on-the-phone)).

## transcription_failed
**"Couldn't turn that into text. Try again."** Your recording wasn't saved anywhere, so say it again. If it keeps failing, open **Settings → Voice**, press **Delete** and **Download** the model again (the file may be damaged), or try the other model.

## database_unavailable
**"Avchetan couldn't open its database"**, **"Avchetan couldn't update its database"** or **"The database is busy. Try again in a moment."** Avchetan keeps your entries in a file in your user folder, and it couldn't open that file.
- Right-click the tray icon → **Quit Avchetan**, then start it again from the Start menu.
- Check that your disk isn't full.
- If you use a backup or sync tool (OneDrive, Dropbox) on `%APPDATA%\app.avchetan`, exclude that folder. Those tools can lock the file while Avchetan is using it.
- On Android: close the app fully and open it again, and check that your phone has free storage.

## database_needs_recovery_key
**"This PC's data is locked: enter your recovery key."** From v0.6.0 the database on a PC is encrypted, and its key is kept in Windows Credential Manager. That key is gone, as happens after Windows is reinstalled or when Avchetan's folder is copied to another PC. A copy of the key is kept next to the database, encrypted to your [recovery key](backup-and-restore.md#your-recovery-key), so the recovery key opens your data again.
- Paste the key (or the whole key file you saved) into **Recovery key** on the screen Avchetan shows, and choose **Open my data**. Spaces and capitals don't matter.
- No key file? Copy it from **Settings → Your data → Recovery key → Show recovery key** on another of your devices.
- **"That recovery key doesn't open this PC's data":** the database was encrypted while this PC had a different recovery key. Try the key from the devices this PC synced with at the time, or an older key file.
- No key opens it? See [database_key_lost](#database_key_lost).

## database_key_lost
**"The key to this PC's data is gone."** The database is encrypted, its key isn't in Windows Credential Manager, and there's no copy of the key that a recovery key could open (the file `avchetan.db.key.age` next to it is missing). The data in that file can't be read without its key.
- If you copied Avchetan's folder from an old PC or a backup drive, copy `avchetan.db.key.age` from the same place into `%APPDATA%\app.avchetan`, then start Avchetan again.
- Otherwise choose **Start fresh…** on the screen Avchetan shows. The locked file is moved aside as `avchetan.db.locked` (not deleted) and Avchetan starts with no entries. A PC that syncs gets its entries back from your hub when you pair it again; on its own, restore a [backup](backup-and-restore.md#restore).

## database_encrypt_failed
**"Couldn't encrypt this PC's database."** The one-time encryption of this PC's database didn't finish, so Avchetan kept using the unencrypted file. Nothing is lost, and it tries again at the next start.
- Check that the disk has free space: encrypting writes a second copy of the database for a moment.
- If you use a sync tool (OneDrive, Dropbox) on `%APPDATA%\app.avchetan`, exclude that folder.
- Encryption starts with a backup, so see [backup_needs_recovery_key](#backup_needs_recovery_key) and [backup_failed](#backup_failed) too.
- If it keeps failing, please [report it](https://github.com/tulsiram-sunrise/avchetan/issues/new?template=bug-report.yml) with the log (**Settings → General → Open log folder**); the log never holds your entries.

## database_waits_for_recovery_key
**"This PC's database isn't encrypted yet."** From v0.6.0 the database on a PC is encrypted at the first start after the PC has your [recovery key](backup-and-restore.md#your-recovery-key): the key is needed for the backup made just before, and for the copy of the database key that lets you open your data after Windows is reinstalled. Get the key to this PC as for [backup_needs_recovery_key](#backup_needs_recovery_key), then quit Avchetan from the tray and start it again.

## db_query_failed
**"Couldn't save this entry"** or **"Couldn't save this change."** Your text stays in the box, so nothing is lost. Press Enter to try again. If it keeps failing, quit and restart Avchetan, then see [database_unavailable](#database_unavailable).

## db_newer_than_app
**"Your data was saved by a newer Avchetan. Install the latest version."** A newer version of Avchetan updated this device's database, and this older version can't read it safely, so it doesn't touch it. Install the latest version of Avchetan; your entries are all there. If you restored an older app on purpose, keep the newer one instead.

## secret_store_failed
**"Couldn't reach this device's password store, where Avchetan keeps keys and tokens."** Avchetan keeps API keys and this device's sync key in Windows Credential Manager (on Android, the phone's keystore), never in its own files. Restart Avchetan. On Windows, if it keeps failing, restart the PC: the Credential Manager service may have stopped. Nothing is lost, but sync and cloud models wait until the keys can be read.

## dock_unavailable
**"The capture box isn't responding."** Your change wasn't saved. Right-click the tray icon → **Quit Avchetan**, start it again, and repeat the change.

## backup_failed
**"Couldn't back up the database."** Your entries are fine; only the copy failed. Check that the disk (or the phone) has free space, then try **Back up now** in **Your data**. Avchetan tries again every hour on its own.

## backup_invalid
**"Invalid backup name."** This is a bug in Avchetan, not something you did. Please report it; your data is not affected.

## backup_needs_recovery_key
**"Backups wait for your recovery key."** From v0.6.0 every backup is encrypted to your [recovery key](backup-and-restore.md#your-recovery-key), and a device that doesn't have the key makes no backup rather than a plain one. Your entries are fine, and the device's earlier backups stay.
- **A PC or phone waiting to pair:** pair it with your hub ([Pair your phone](pair-your-phone.md)); the key comes with the pairing code, and backups start again on their own.
- **Your data says "Enter it under Recovery key below":** your hub has a key this device wasn't given (a PC paired with a cloud or Docker server by its setup secret). Copy the key from a device that has it, or paste the whole file you saved, under **Settings → Your data → Recovery key** (on the phone, **More → Your data**).
- **A hub or server:** it makes no backup until a device has a recovery key. Pair a device; the hub keeps only the key's public half.
- **Restoring an encrypted hub backup:** on the PC, enter your recovery key first. From a terminal, give the file you saved as the second argument to `restore:hub` ([Restore](backup-and-restore.md#restore)).

## backup_folder_missing
**"That folder can't be found."** Backups are also saved to a folder you chose in **Your data** ([Also save backups to a folder](backup-and-restore.md#also-save-backups-to-a-folder)), and it isn't there now. The backup on the device itself was still made.
- **A USB drive:** plug it back in (on Windows, with the same drive letter), then choose **Back up now** in **Your data**.
- **A folder that was moved or renamed, or a drive that's gone for good:** choose **Choose another folder** in **Your data**.
- **Android:** the phone may have dropped Avchetan's permission for that folder (after a restore or a storage change). Choose the same folder again.

## backup_folder_failed
**"The last copy couldn't be saved there."** The folder you chose for backups is there, but the copy failed: usually the drive is full or read-only, or a sync tool (OneDrive, Google Drive) had the file locked. Free some space, then choose **Back up now** in **Your data**. If it keeps happening, choose another folder. The backup on the device itself was still made.

## backup_check_failed
**"A new backup didn't open correctly, so the earlier ones were kept."** Avchetan opens every new backup before it deletes an older one, and this one didn't match the database. It is kept aside as a file ending in `.failed` in the backups folder, and your earlier backups are untouched. Check that the disk (or the phone) has free space and isn't failing, then try **Back up now** in **Your data**. If it keeps happening, please [report it](https://github.com/tulsiram-sunrise/avchetan/issues/new?template=bug-report.yml) (don't attach the backup).

## backup_key_wrong
**"None of your recovery keys opens this backup."** The backup was encrypted to another recovery key. Each device also keeps the keys it held before, so this usually means the backup came from another person's Avchetan, or from a set of devices that made its own key. Use the recovery key file saved when that backup was made.

## backup_unreadable
**"The backup file is damaged."** The file was cut short or changed after it was written, so it can't be opened safely. Use another day's backup.

## export_failed
**"Couldn't save the export."** Check that the disk has free space. On Android, pick a folder you can write to, such as *Downloads*, and try again. An encrypted export is opened again with your recovery key before it is saved, and nothing is saved if that fails; if it keeps failing, please [report it](https://github.com/tulsiram-sunrise/avchetan/issues/new?template=bug-report.yml).

## folder_picker_failed
**"Android's folder picker didn't open."** The screen for choosing a folder (for an export or a backup copy) failed before you could choose. Try again. If it keeps failing, check that Android's *Files* app isn't turned off in Android's settings (Apps → Files), then restart the phone.

## export_invalid
**"Invalid export file name."** This is a bug in Avchetan, not something you did. Please report it; your data is not affected.

## export_needs_recovery_key
**"Encrypted exports need your recovery key."** An encrypted export is locked with your [recovery key](backup-and-restore.md#your-recovery-key), and this device doesn't have it yet. Your entries are fine.
- **A PC or phone waiting to pair:** pair it with your hub ([Pair your phone](pair-your-phone.md)); the key comes with the pairing code.
- **Your data says "Enter it under Recovery key below":** copy the key from a device that has it, or paste the whole file you saved, under **Settings → Your data → Recovery key** (on the phone, **More → Your data**).
- **You need the data now:** choose **Plain files…** instead, and delete the folder when you're done.

To open an encrypted export, see [Open an encrypted export](backup-and-restore.md#open-an-encrypted-export): Windows' own ZIP viewer can't, 7-Zip can.

## open_failed
**"Couldn't open the folder."** Open File Explorer and go to the folder by hand: `%APPDATA%\app.avchetan\backups` for backups, or `Documents\Avchetan exports` for exports.

## restore_target_not_empty
**"The data folder is not empty."** A hub restore never overwrites data. Stop the hub, rename the `pglite-data` folder, and run the restore again ([Back up and restore](backup-and-restore.md#restore)).

## hub_port_in_use
**"Couldn't start: another program is using port 8787."** Usually a hub you started by hand in a terminal (`start:hub`) or with Docker is still running. Stop it: press **Ctrl+C** in its window, or run `docker compose -f deploy/home-hub/compose.yml down`. Then click **Turn on the hub** again. If another program needs port 8787, click **Use another port** under the message instead: Avchetan picks a free port, restarts the hub on it and moves this PC over. You can also choose one yourself under **Port** in the same section. Either way, phones and other PCs must [scan the pairing code](pair-your-phone.md) again, because the address changes, and the firewall line in the checklist asks once more for the new port.

## hub_crashed
**"Couldn't start the hub."** The hub stopped five times in a row soon after starting. Open **Settings → Hub & sync → Home Hub on this PC → Recent hub log** and look at the last lines:
- `database setup problem`, `settings problem` or `startup failed`: the line names the cause.
- Nothing useful: quit Avchetan from the tray, start it again, and turn on the hub. If it still fails, restore the hub's data from a backup ([Back up and restore](backup-and-restore.md)).

## hub_not_organizing
**"Your hub can't organize entries: its own sync keeps failing"** or **"… entries have waited over an hour for the hub to organize"** in the Setup check. The hub organizes the entries other devices leave to it, and it has stopped keeping up.
1. Look at the hub's models in the same Setup check: Ollama running and the model downloaded, or the API key saved. Fix any line marked as a problem.
2. Restart Avchetan on the PC that runs the hub: right-click the tray icon → **Quit Avchetan**, then open it again. Waiting entries are organized within a few minutes after that.
3. If the warning comes back, turn on **Detailed log for 1 hour**, wait until it shows again, and [send the log](#send-a-log) with a problem report.

## hub_program_missing
**"The hub program isn't installed with this copy of Avchetan."** Install Avchetan again from the installer. In a development copy, build it first: `pnpm --filter @avchetan/server build:sidecar`.

## hub_token_missing
**"The hub has no setup secret yet."** Turn the hub off and on again in **Settings → Hub & sync → Home Hub on this PC**. Avchetan makes a new setup secret when it turns the hub on, and pairs this PC with it.

## hub_config_failed
**"Couldn't save the hub's settings."** Avchetan writes them to `%APPDATA%\app.avchetan\hub\hub.json`. Check that the disk isn't full, and that a backup or sync tool (OneDrive, Dropbox) isn't locking that folder. Then try again.

## hub_import_failed
**"Couldn't copy the hub data."** Copying the `pglite-data` folder stopped partway, usually because the disk is full or another program has the folder open. Nothing was changed: the built-in hub still has no data, and the folder you chose is untouched. Make room on the disk, close the program that started the old hub, and try again.

## hub_import_not_hub_data
**"That folder doesn't hold hub data."** Choose the folder named `pglite-data` itself, not the folder around it. For a hub started from the source code, it is `avchetan-code\apps\server\pglite-data`.

## hub_import_target_not_empty
**"The built-in hub already has data."** Avchetan never overwrites a hub's data. To use other data instead, turn the hub off, quit Avchetan, rename `%APPDATA%\app.avchetan\hub\pglite-data`, and try again.

## hub_encrypt_failed
**"The hub's data couldn't be encrypted yet; the hub runs on it as before."** From v0.11.1 a hub encrypts its own data once you have a [recovery key](backup-and-restore.md#your-recovery-key). Something stopped that, so nothing changed: your entries are all there and your devices sync. The hub tries again each time it starts.
- On a PC, click **Try again** under **Settings → Hub & sync**; elsewhere, restart the hub. If a virus scanner, backup or sync tool was holding one of its files, that is often enough.
- If it keeps failing, the hub's log (**Recent hub log** on a PC) has a line *hub data not encrypted* with the reason.

## hub_encrypt_no_space
**"Encrypting the hub's data needs … MB of free space."** The hub makes an encrypted copy and checks it before it deletes the readable files, so for a few minutes both are there. Free that much space on the disk that holds the hub's data and click **Try again** under **Settings → Hub & sync**, or restart the hub. Until then it runs on its data as before.

## hub_data_needs_recovery_key
**"The hub's data is locked: enter your recovery key."** The hub's data is encrypted and its key is gone, or belongs to another hub. That happens after Windows is reinstalled, or when only the data folder was moved to another machine. A copy of the key lies in that folder, encrypted to your [recovery key](backup-and-restore.md#your-recovery-key), so the recovery key opens it.
- On a PC, paste it into **Recovery key** under **Settings → Hub & sync** and click **Open the hub's data**. When you turn on a hub with **Use data from a hub I ran before…**, the same box appears below the folder you chose; nothing is copied until the key fits.
- For a hub in Docker, open a terminal in the `avchetan-code` folder and run `docker compose -f deploy/home-hub/compose.yml run --rm server node server.mjs unlock`. Paste your recovery key when it asks (it isn't shown) and press Enter. The hub then starts by itself within a minute. For a hub run from the source, use `pnpm --filter @avchetan/server unlock:hub` and start it again.
- **It says `HUB_DATA_KEY` is set to another key?** Remove that setting, run `docker compose -f deploy/home-hub/compose.yml up -d`, then unlock again.
- Use the recovery key your devices have now. If you made a new one while the hub couldn't be reached, try the one before it too.
- No key opens it? Your devices still hold all your entries: rename the hub's data folder, start the hub, and pair them again. Or restore one of the hub's [backups](backup-and-restore.md) with the recovery key from its day.

## hub_data_key_invalid
**"The key to the hub's data is damaged."** The hub found a key for its data, but it isn't one: it was cut short or changed. Avchetan never replaces it by itself, because a new key wouldn't open your data.
- On a PC, the key is in Windows Credential Manager, under *hub:server:data-key*. Remove that entry and start the hub: Avchetan takes the key from the copy in the data folder, with your recovery key.
- If you set `HUB_DATA_KEY` yourself, copy the whole value again, without spaces or line breaks.
- If the hub keeps its key in a file (`HUB_DATA_KEY_FILE`), put that file back from a copy, or put it back with your recovery key: the command is [above](#hub_data_needs_recovery_key).

## server_settings_invalid
**"A setting of the hub or server isn't valid."** It shows as *settings problem* in the log of a hub in Docker, a hub run from the source, or a cloud server. The server doesn't start, because one of its settings can't be used. The line names the setting and says what it must be, never its value. Correct it where you set it (the `.env` file, `compose.yml` or your host's settings page) and start the server again.
- **"… must be outside PGLITE_DATA_DIR"** (from v0.11.1): the hub's data folder may hold only the data, because the hub deletes everything else in it when it encrypts the data. Stop the hub, move your backups or key files to a folder beside the data folder, and set `BACKUP_DIR`, `HUB_SECRET_KEY_FILE`, `HUB_DATA_KEY_FILE` or `SYNC_TOKEN_FILE` to the new place. Move the files too, not only the setting: with a new `HUB_SECRET_KEY_FILE` that is empty, every device has to pair again.

## hub_old_data_delete_failed
**"Couldn't delete that folder."** Another program, such as a backup or sync tool or a virus scanner, has one of its files open, or part of the folder is read-only. Close that program and click **Delete…** again. Or click **Open hub folder** and delete the folder whose name starts with `pglite-data-before-restore-` yourself. Never delete `pglite-data`: that is your hub's data.

## hub_restore_failed
**"The backup couldn't be restored; the hub kept its data."** Nothing changed: the hub is back on the data it had, and running again if it was on. Open **Recent hub log** for the reason. Try an older backup, or check that the disk isn't full.

## hub_backup_invalid
**"Not a hub backup, or that backup is gone."** The file was renamed or deleted. Close and reopen **Hub backups** to see the backups that are there.

## hub_backup_failed
**"Couldn't read the hub's backups."** Avchetan couldn't open `%APPDATA%\app.avchetan\hub\backups`. Check that a backup or sync tool isn't locking it, then close and reopen **Hub backups**. The hub keeps making its daily backups regardless.

## hub_running
**"Turn the hub off before using other hub data."** Click **Turn off the hub** first.

## ollama_not_running
**"Ollama isn't running on this PC."** Install Ollama from [ollama.com/download](https://ollama.com/download) and open it once; it then runs in the background and starts with Windows. Click **Check again**. If it is installed, look for its llama icon in the taskbar tray, or open it from the Start menu.

## model_missing
**"Ollama hasn't downloaded"** a model. Ollama runs, but the model Avchetan is set to use isn't on that PC yet, so entries wait to be organized.
- On this PC: click **Download it** in the Setup check. For the hub's models, use **Download them** in **Settings → Hub & sync → Home Hub on this PC**. Models are a few GB, so this takes a while.
- On a phone, the message is about the hub's PC: open Avchetan on that PC and download the models there.

## network_public
**"Your network is set as Public."** Windows blocks phones from reaching a PC on a Public network. For your home network only, open **Settings → Network & internet → Wi-Fi** (or **Ethernet**), click the network, and set **Network profile type** to **Private**. Keep café, office and hotel networks Public.

## firewall_declined
**"Windows wasn't allowed to add the firewall rule."** You clicked **No** when Windows asked. Click **Allow phones to connect** again and choose **Yes**. Your Windows account needs to be an administrator; if it isn't, ask whoever manages the PC to approve it.

## firewall_failed
**"Adding the firewall rule failed."** Add the rules by hand instead: [Setup: Home Hub, Let your phone reach the PC](setup-home-hub.md#let-your-phone-reach-the-pc) and the rule in [Tailscale](remote-access-tailscale.md). Some antivirus programs replace the Windows firewall; then allow port 8787 in that program instead.

## network_check_failed
**"Couldn't check this PC's network."** Avchetan asks Windows PowerShell about the network and firewall, and it didn't answer. Restart Avchetan. Phones can still connect if the network is Private and the firewall rule exists ([Setup: Home Hub, Let your phone reach the PC](setup-home-hub.md#let-your-phone-reach-the-pc)).

## tailscale
**"Tailscale isn't connected."** This is optional. Tailscale isn't installed, or it's switched off or signed out on this PC (the Tailscale icon by the clock shows which). To sync with your phone away from home, follow [Use your phone away from home](remote-access-tailscale.md).

## bluetooth_failed
**"Bluetooth is off on this PC. Turn it on, then try again", "This PC's Bluetooth can't show it to phones" or "Windows couldn't show this PC over Bluetooth."** Turn on Bluetooth in Windows' settings (**Bluetooth & devices**), then click **Show this PC to my phone** again. If it still fails, turn Bluetooth off and on once. Some older or USB Bluetooth adapters can't broadcast at all; use [Tailscale](remote-access-tailscale.md) on that PC instead. Details: [Let your phone find the PC over Bluetooth](setup-home-hub.md#let-your-phone-find-the-pc-over-bluetooth).

## no_local_address
**"This PC isn't on a local network, so there is no address to show."** Connect the PC to the same Wi-Fi as your phone, or to your phone's hotspot, then click **Show this PC to my phone** again.

## nearby_nothing_found
**"No PC found."** (**Find my PC nearby** on the phone.) The PC shows itself for 5 minutes at a time: on the PC, open **Settings → Hub & sync**, tick **Let my phone find this PC over Bluetooth**, click **Show this PC to my phone**, and try again on the phone within 5 minutes. Keep the phone within a few metres of the PC, and check that both have the right time: a clock more than 15 minutes off hides the PC. If the switch isn't there, the hub is off or that PC's Bluetooth can't broadcast.

## nearby_unreachable
**"Found your PC, but this network doesn't let your phone reach it."** Bluetooth gave the PC's address, but the phone can't connect to it. Usually the phone and the PC are on different networks, or the Wi-Fi keeps devices apart, as guest, office and hotel networks often do. Connect both to the same Wi-Fi, connect the PC to your phone's hotspot, or use [Tailscale](remote-access-tailscale.md). On the PC, also check that the network is set as [Private](#network_public).

## nearby_search_failed
- **"Bluetooth is off on this phone. Turn it on, then try again."** Swipe down from the top of the screen and tap **Bluetooth**.
- **"Android doesn't let Avchetan look for nearby devices. Allow Nearby devices in the phone's settings."** Tap **Open phone settings → Permissions → Nearby devices → Allow**. Avchetan uses it only for **Find my PC nearby**, never for your location.
- **"The Bluetooth search failed. Wait half a minute, then try again."** Android limits how often an app may search. If it keeps failing, turn Bluetooth off and on.

## database_url_invalid
**Cloud server log: "DATABASE_URL is not a valid address."** Usually the database password contains `#`, `/`, `?` or `%`, which break the address. Reset the database password to one with only letters and numbers, build the line again ([Setup: Cloud server](setup-cloud.md#part-1--the-database-supabase), Part 1, step 4), and paste it into `DATABASE_URL`. Also check that it starts with `postgresql://`, has no spaces, and that `[YOUR-PASSWORD]` was replaced including the square brackets.

## database_ipv6_unreachable
**Cloud server log: "The database address is IPv6 only."** You copied Supabase's **Direct connection** string. In Supabase, click **Connect**, change **Method** to **Session pooler**, and use that string. Its host ends in `pooler.supabase.com` and the user is `postgres.` followed by your project id.

## database_certificate_missing
**Cloud server log: "The database certificate file … is missing."** In Render, open your service → **Environment → Secret Files**, and check that there's a file named exactly `supabase-ca.crt` holding the certificate you downloaded from Supabase.

## database_password_wrong
**Cloud server log: "The database rejected the password."** Reset the database password in Supabase (**Project Settings → Database**), and put the new one into `DATABASE_URL` in place of the old one.

## other_errors
**"Something inside Avchetan went wrong. Restart it; if it happens again, please report it"**, **"The app needs a restart"**, or an error whose **Help** link brought you here. This is a bug in Avchetan, not something you did.
1. Quit Avchetan (on Windows: right-click the tray icon → **Quit Avchetan**; on Android: close it from recent apps) and open it again.
2. Run the [Setup check](#setup-check).
3. If it happens again, [report it on GitHub](https://github.com/tulsiram-sunrise/avchetan/issues/new?template=bug-report.yml) (Windows: **Settings → General → About → Report a problem**; Android: **More → Report a problem**), with the error text and what you were doing. Don't include your entries or tokens.
4. If asked for the log, attach it (see [Send a log](#send-a-log)).

## Send a log
Avchetan keeps a log of what it did and the error codes it met: IDs, counts, times and where in Avchetan's code an error happened, never what you wrote, your keys or your tokens. Every error you see on screen is in it too.
- **Windows:** **Settings → General → Open log folder** opens the folder (`%LOCALAPPDATA%\app.avchetan\logs`). `avchetan.log` is the current file; up to four older ones are kept, about 1 MB each, and older ones are deleted. Times are in UTC. It includes the built-in hub's log. Attach `avchetan.log` to the report.
- **Android:** **More → Log** shows what the app did since you opened it, newest first. Tap **Share** to send it (for example to an email you then attach to the report). It is kept only while the app is open and never saved to the phone's storage.

**Detailed log.** When the normal log doesn't show enough, you may be asked for a detailed one. It adds each request (the address, never what was sent), each sync step and each entry organized, with how long it took. Still never what you wrote.
1. Turn it on: **Settings → General → Detailed log for 1 hour** on Windows (it covers the built-in hub too), or **More → Log → Detailed log for 1 hour** on Android.
2. Do what went wrong again, or wait until it happens.
3. Send the log as above. The detailed log turns itself off after an hour; **Turn off the detailed log** ends it sooner.

## Entries stay "pending"
Normal when offline or when the hub is unreachable. They are processed automatically later. If they stay pending while everything is connected, open **Review** in the main window: it shows the reason for each entry.

## Usage access is restricted
On Android 15 and later, the switch for **Usage access** (*App usage data* on some phones) can be grey, with *Controlled by Restricted Setting* or a message that access was denied. Android does this to any app installed from a downloaded file instead of Google Play. To allow it for Avchetan:

1. Tap the grey switch once and close the message, if there is one. Android offers the next step only after it has refused once.
2. Go to your home screen, press and hold the Avchetan icon, and tap **App info**.
3. Tap **⋮** at the top right, then **Allow restricted settings**, and confirm with your screen lock if asked.
4. In Avchetan, open **More → Screen time settings**, tap **Open settings** and turn the switch on.

This allows only what you turn on yourself. Avchetan uses it to see which app is open and for how long, never what is in it ([Privacy](privacy.md#screen-time)). If there is no **⋮** menu, repeat step 1.

## Day plan
How it works is in [Plan my day](day-planner.md).
- **The AI read something wrong:** change it in the list before you save, or say it in other words. A small model does better with short lists: put commas between things, and write lengths like `2h` or `45 min`.
- **Everything is under *Didn't fit*:** for today, hours that have passed don't count. Change **Free hours**, or plan another day.
- **Save stays grey:** nothing has a place in the plan yet, or nothing changed. On the phone, first finish the item you opened.
- **Two things overlap:** you set both times, a routine got a new time, or two devices planned the day while they couldn't sync. **Replan from now** sorts out everything except times you set that are still to come.
- **An item disappeared from a plan:** its task was deleted or cancelled. It comes back if you bring the task back.
- **The phone shows no plan that the PC made:** open Avchetan on the phone so it syncs. Both apps need v0.12.0 or later.
- **No notification at a start:** turn on **Notify me at each start** under that plan, and check [When a reminder doesn't ring](reminders.md#when-a-reminder-doesnt-ring).

## Daily brief
**"Couldn't make the brief"** shows the reason and a **Help** link for it, usually [llm_auth](#llm_auth), [llm_no_credit](#llm_no_credit), [llm_rate_limit](#llm_rate_limit) or [server_unreachable](#server_unreachable). After fixing it, click or tap **Try again**.
- **No brief on a day:** a day without entries gets none, and a brief you deleted isn't made again by itself. Use **Make a brief** on that day.
- **No brief on the phone at the brief time:** expected. Android doesn't let apps run on time in the background, so the phone makes it when you open Avchetan or tap the reminder.
- **No Windows notification:** check that notifications for Avchetan are on in Windows **Settings → System → Notifications**, and that *Do not disturb* is off.
- **No reminder on the phone:** turn **Remind me** on in **More → Daily brief**, and allow notifications for Avchetan in Android's settings. Reminders come only on days you logged something.

More in [Daily brief](daily-brief.md).
