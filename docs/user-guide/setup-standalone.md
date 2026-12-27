# Setup: Just one device

**Goal:** use Avchetan on a single PC or a single phone.
**You need:** the Avchetan installer (Windows) or app (Android), plus **either** the free [Ollama](https://ollama.com) app on your PC (private, free AI) **or** an API key from an AI provider.

## Steps (Windows)

1. Download the Avchetan installer (the file ending in `windows-x64-setup.exe`) from the [GitHub Releases page](https://github.com/tulsiram-sunrise/avchetan/releases/latest), and run it. If Windows says **Windows protected your PC**, click **More info**, then **Run anyway**: the installer isn't signed with a certificate yet ([why, and how to check the file](install-and-update.md#windows)).
2. On **Choose a look**, pick a theme or click **Next**. On the **Welcome to Avchetan** screen, choose **Just this PC**.
3. Choose the AI that organizes your entries: Ollama on this PC if you have it, or a provider with an API key ([details](ai-models.md)).
4. Optional: click **Turn on the app lock** to lock Avchetan with Windows Hello ([app lock](app-lock.md)).
   **Check for new versions** is on: once a day Avchetan asks GitHub for the latest version number and sends nothing about you. Untick it if you'd rather not ([Update](install-and-update.md#update)).
5. Click **Finish**. The shortcut is **Ctrl+Shift+Space**; you can change it in **Settings**.

## Check it worked

Press **Ctrl+Shift+Space**, type `Walked 30 minutes, remind me to buy milk tomorrow` and press Enter. Within a few seconds the entry shows a ✓, with an activity and a task underneath.

## Steps (Android)

1. Install the Avchetan app and open it. On **Choose a look**, pick a theme or tap **Next**. On **Welcome to Avchetan**, tap **Just this phone**.

![The phone's Welcome to Avchetan screen with Connect to my hub or server and Just this phone](images/capture-on-android-welcome.png)
2. Choose a provider and paste your API key ([details](ai-models.md)).

The Welcome screen also offers **Turn on the app lock**, to lock Avchetan with your fingerprint, face or PIN ([app lock](app-lock.md)). It is optional, and you can turn it on later under **More → App lock**. Below it, **Check for new versions** is on: turn it off there, or later in **More → About**, if you don't want Avchetan to ask GitHub for the latest version once a day.

## Later

To add another device, switch to [Home Hub](setup-home-hub.md) or [Cloud](setup-cloud.md). Everything you've entered is uploaded on the first sync.
