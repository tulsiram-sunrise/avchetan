# Privacy

Avchetan is made to keep your entries yours. This page says what leaves your devices, and where it goes.

## What Avchetan never does

- It has **no analytics, no tracking and no crash reporting.** Nobody, including the people who make Avchetan, learns that you use it or what you write.
- It has **no account** with us. There is no Avchetan company server: the only servers are ones you run or choose.
- It doesn't show ads or sell data.

## What leaves your device, and only if you set it up

| What | Where it goes | When |
|---|---|---|
| Your entries, to be organized (with the app and window title they were typed over on the PC, see [Window context](capture-on-windows.md#window-context-and-rules), and the first 1 KB of any text you [attached from the clipboard](capture-on-windows.md#attach-the-clipboard), except for `!private` entries), your questions in **Ask**, what you type after `/teach`, `/plan` or an unknown `/command` or in the box on **Plan my day** (with today's date, and never your tasks or routines), and a day's entries for its [daily brief](daily-brief.md). With [screen time](screen-time.md) on, also screen-time totals by project, focus blocks and late time; **app names** only to a model on your own computer | The AI model you chose in **AI models**: Ollama on your own PC, or a cloud provider such as Groq, Google Gemini, OpenAI, Anthropic, or an OpenAI-compatible service you name ([AI models](ai-models.md)) | Only after you choose a model. With Ollama, nothing leaves your home network. With a cloud provider, that provider's privacy policy applies, and the setting says so when you choose it. |
| Everything you have in Avchetan | Your hub or server, to sync your devices | Only after you pair a device. A Home Hub is your own PC. A cloud server is one you set up. |
| Model downloads | ollama.com, through Ollama | When you click **Download them** in the hub checklist. |
| An ordinary request for the latest version number, with nothing about you, your device or your version in it (since v0.10.0). As with any web page, GitHub sees your internet address | GitHub (api.github.com) | Once a day, **unless you turn it off**: **Check for new versions** in setup, in **Settings → General → About** (Windows) or in **More → About** (Android). This is the one request that is on from the start. |
| Opening this guide or a bug report | Your browser, to GitHub | When you click **Help**, **User guide** or **Report a problem**. |

**Your voice** never leaves the device you talk into. The PC turns it into text with a speech model running on the PC, and the phone uses its own on-device speech recognition (never Google's online one). The recording is deleted as soon as it is text; only the text is saved, like a typed entry. Downloading the PC's speech model fetches it from huggingface.co, once, when you press **Download** in **Settings → Voice** ([Voice](voice.md)).

**Your hub or server can read your entries.** They are not end-to-end encrypted, because the server searches them and organizes entries your devices left waiting. A Home Hub keeps them on your own PC and, from v0.11.1, encrypts its files there ([details](backup-and-restore.md#your-hubs-data-is-encrypted)). A cloud server keeps them with whoever hosts its database: with the [free cloud setup](setup-cloud.md), that is Supabase. Choose the Home Hub if you don't want a company holding your entries.

**What you taught Avchetan** ([your own commands and shortcuts](teach-avchetan.md), from v0.11.0) is your words too, so it is kept like an entry: it syncs only to your own hub or server, which can read it, and it is in your exports and backups. Avchetan's log says only how many steps ran, never their names or words. When you teach in your own words, the AI model you chose sees **only what you typed**, never your entries, tasks, categories or projects; your device matches those names itself. Making one by hand, and using either kind, involves no AI. An entry that a command logs is an ordinary entry and is organized like any other, by the AI model if you set one; a shortcut's entry is not. Don't put a password in one: it is stored as readable text.

**Your day plans** ([Plan my day](day-planner.md), from v0.12.0) are kept like entries too: they sync only to your own hub or server, and they are in your exports and backups. The AI model you chose sees **only what you typed in the box** and today's date. Your tasks, routines, entries and how long things usually take you are matched on your device. `!private` has no effect in that box, so with a cloud model add private things one by one instead. A planned task can be named to the model that writes your [daily brief](daily-brief.md), like any task; one from a private entry goes only to a model on your own computer, and something kept **Only in the plan** is never named. A notification at a start names the item, except with the [app lock](app-lock.md) on or for a task from a private entry. Avchetan's log holds only counts, never what you plan.

**Private entries** (`!private`, or a [private tag](ai-models.md#private-entries)) never go to a cloud AI provider, for any job. They do sync to your own hub or server.

API keys and each device's own sync key are stored in Windows' Credential Manager or Android's secure storage, never in plain files. Since v0.6.0 everything a device and your hub send each other is encrypted with that device's key, even on a home network without `https://`. Avchetan's own logs record counts and durations, never what you wrote.

## Screen time

[Screen time](screen-time.md) is off until you turn it on. When it is on:

- **Kept:** how long each app was in front each hour, its project, your focus blocks and, for editors, IDEs and design tools, the project name from the title (the folder, solution or design file; [which apps](screen-time.md#the-settings)). **Never kept:** window titles, which are looked at only for a moment to match your rules. **After 90 days** (from v0.10.2) the hours of a day become one total per app, with only its late time apart. **On the PC only, for 7 days:** the minutes a browser spent on a listed work site, such as GitHub, with no project ([which sites, and how to turn it off](screen-time.md#browser-time)); they don't sync and no AI model sees them. **Never recorded:** the apps under **Never note these apps**, the apps you ignore, and anything outside the hours you chose.
- **On the phone** (off until you turn it on there): which app was open and for how long, from Android's Usage access, which you allow in Android's settings. Android gives no titles or content. Turn the permission off and nothing is read, not even later for the time it was off. The small icons of the apps you use are kept and synced like the apps' names, taken from your own devices and never fetched from the internet. The home screen, Avchetan itself and password managers are never recorded.
- **Where it goes:** it syncs like your entries, so your hub or server can read it. Your [goals](screen-time.md#goals), which name apps and projects, sync the same way, and no AI model sees them. Totals, projects and focus blocks may go to the AI model you chose. **App names** go only to a model on your own computer (Ollama); those project names go to no model at all. Neither goes into the daily brief's text, which syncs.
- **Deleting:** a day, a range or everything (and **Ignore app** for one app) deletes it on all your devices. The rows left behind keep no app and no minutes, and from v0.10.2 they are removed for good once 30 days have passed and every paired device has heard of the deletion. **Forget the last hour** in the tray drops this PC's last hour.
- Avchetan's log says how many hours and focus blocks were saved, never which apps.

**Finding your PC over Bluetooth** (from v0.10.1, off until you turn it on on the PC): the PC sends its local address and a code that changes every 15 minutes, for 5 minutes at a time, never entries or keys. Someone nearby could read the address, which is of no use outside your network. The phone listens only when you tap **Find my PC nearby**, for at most 10 seconds, and only for your own hub. Android's *Nearby devices* permission is used for nothing else, and never for your location ([how it works](setup-home-hub.md#let-your-phone-find-the-pc-over-bluetooth)).

## What you use

**What you use** (from v0.13.0, in **Settings → General → About** on Windows and **More → About** on Android) is a page for you, not for us. It counts what is already on the device, such as entries typed or spoken, and keeps one small list: the name of each Avchetan page opened and command used, with how many times each day. **Never in it:** anything you typed, the names of commands you taught, or other apps. The list is kept for 90 days on that device only. It is never synced, sent, logged or put in an export. A [backup](backup-and-restore.md) is a copy of the whole database, so it includes the list. Turn it off with **Count what I use**, or empty it with **Clear**.

## Your data on your devices

Your entries are stored on each device you use, and on your hub or server if you sync. You can [export everything or back it up](backup-and-restore.md) at any time, and [uninstalling](install-and-update.md#uninstall) explains how to remove it.

## Locking the app

The [app lock](app-lock.md) keeps people who use your unlocked phone or PC from reading your entries; it unlocks with the device's own fingerprint, face or PIN. It doesn't encrypt files itself.

## Encryption, and two things Avchetan leaves to others

- **On a PC,** Avchetan encrypts its own database (from v0.6.0, [details](backup-and-restore.md#this-pcs-database-is-encrypted)) and the hub's data (from v0.11.1, [details](backup-and-restore.md#your-hubs-data-is-encrypted)). That protects a copied folder, a cloud backup of your profile, or a disk taken out of the PC. It doesn't protect against someone signed in to your Windows account, so lock your PC. Windows Device Encryption or BitLocker also covers everything else on the disk; turn it on if your PC has it.
- **On the phone, Android does it.** Phones sold with Android 10 or newer (and most older ones) encrypt their storage with a key tied to the phone and your screen lock, and keep other apps out of Avchetan's files. A second layer in Avchetan would keep its key on the same phone, so it would add little, and it would mean replacing the library that holds your entries. Set a screen lock: without one, Android's encryption protects much less.
- **On your home network there is no `https://`, and it isn't needed for your entries.** Browsers' padlock needs a certificate for a public name, which a PC at home doesn't have. Instead, each device and your hub learn each other's keys when you pair, and encrypt every request and answer with them. Someone on your Wi-Fi can see that two devices talk, when and how much, but not what they say, and can't pretend to be your hub. A server on the internet uses `https://` as well. **The exception** is a phone set to use Ollama on your PC directly, without the hub: Ollama has no encryption of its own, so on your Wi-Fi what the phone sends it could be read. Let the hub do it, or connect through [Tailscale](remote-access-tailscale.md).

## Questions

Avchetan is open source, so anyone can check these statements in the [source code](https://github.com/tulsiram-sunrise/avchetan). How the app protects data is described for developers in [security and privacy](../conventions/security-and-privacy.md).
