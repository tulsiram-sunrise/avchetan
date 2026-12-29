# Screen time

Avchetan can count how long each app is in front on your PC and your phone, hour by hour and by project, and notice the stretches you spend focused on one thing. It is **off until you turn it on**.

## What is kept, and what isn't

- **Kept:** for each hour, how long each app was in front (for example *Visual Studio Code, 10:00–11:00, 42 minutes*), how many times you switched to it, the project your [window rules](capture-on-windows.md#window-context-and-rules) give it, for editors, IDEs and design tools the **project name** from the title (the folder, solution or design file, such as *avchetan*; from v0.8.1), and **focus blocks**: stretches of 25 minutes or more on one project or app.
- **App icons** (from v0.10.0): a small picture of each app you used, so your other devices can show it. An app shows a coloured circle with its first letter until a device that has the app saves its icon; some Store apps, such as Photos, have none to save and keep the letter. Icons sync like app names, and **Delete screen time… → Everything** deletes them too.
- **Never kept:** window titles (which file, page, document or chat). Avchetan looks at a title only for a moment, to match your rules, to read an editor's project name and to notice a listed work site in a browser, and then forgets it.
- **Kept on this PC only, for 7 days** (from v0.10.1): how many minutes of an hour a browser was on one of these work sites, when that time has no project: GitHub, GitLab, Bitbucket, Jira, Confluence, Linear, Notion, Trello, Asana, Figma, Miro, Google Docs, Sheets and Slides, and Stack Overflow. Avchetan uses it to [suggest a word for a project](#browser-time). Only the site's name is kept, never the page. Other sites and private windows (Incognito, InPrivate) are never noted. It doesn't sync, no AI model sees it, and it isn't in exports.
- **Never recorded at all:** the apps under **Never note these apps** in **Settings → Capture box → Window context** (password managers to start with), Avchetan itself, the desktop and the taskbar.
- Screen time is stored like your entries: on your PC, and on your hub and your phone when they sync. It counts as your data in exports and backups.
- **Deleted** screen time keeps no app and no minutes. An empty row stays behind only so that the deletion reaches your other devices.

## Turn it on

After updating to v0.8.0, **Today** asks once: *Avchetan can count how long you spend in each app. Turn on?* Choose **Turn on**, or **Not now** to leave it off.

Any time later:

1. Open Avchetan from the tray and go to **Settings → Screen time**.
2. Tick **Record screen time on this PC**.

Untick it to stop. What was already recorded stays until you delete it.

## On the phone

The phone can count its own screen time too (from v0.10.0). **Today** on the phone asks once: *See your phone's screen time too?* Tap **Turn on**, or **Not now** to hide it for good. Any time later:

1. Open **More → Screen time settings**.
2. Turn on **Count this phone's screen time**.
3. If it says *Usage access is off*, tap **Open settings**, turn it on for **Avchetan**, and go back. If the switch there is grey or Android says *Restricted setting*, see [Usage access is restricted](troubleshooting.md#usage-access-is-restricted). Some phones call the page *App usage data*.

- **What it counts:** how long each app is open, from the moment you turn it on. Android tells Avchetan only which app was open, never what was in it. Watching a video counts. If you turn off Usage access in Android's settings, nothing is counted until you turn it on again, and the time in between is never read.
- **Never counted:** the home screen, Android's own screens, Avchetan itself and password managers.
- **When it shows:** each time you open Avchetan, and now and then in the background. Android keeps about a week of this, so if Avchetan doesn't run for longer, the card says *The phone didn't record from 2 March to 9 March*.
- **Ignored apps** on the same screen is the list all your devices share. **Ignore an app…** adds one of the phone's apps, even before you use it; **Take off** counts it again from then on.
- **Projects:** a rule for a program on the PC also covers the phone's app of the same name, so *Slack → Engineering* counts Slack on both. For any other app, use **Assign to project** on the card. A short visit (up to 10 minutes) to a browser, files, notes, Teams or Slack counts for the project of the app you were in just before.

![The phone's Screen time page: the day's total for PC and phone, three goals with one passed, a bar for each hour, projects, the apps with no project, and two focus blocks to log](images/screen-time-phone.png)

### The Screen time widget

A widget for your home screen (from v0.10.0): today's total, a bar for each hour, and your top 5 apps from the phone and your PCs. It works whether or not the phone counts its own screen time.

1. Touch and hold an empty part of your home screen, then tap **Widgets**.
2. Find **Avchetan** and drag **Screen time** to your home screen (on some phones, tap it and then **Add**).
3. To change its size, touch and hold it, then drag its edges. Two columns wide, it shows the total and the top 3 apps; one row high, the total and the top 3 apps' icons.
4. Set a [goal](#goals) and it shows there too (from v0.10.1): the first two goals in the widget's full size, or how far your total is in the smaller sizes.

![The Screen time widget on the home screen: today's total, the PC's and the phone's part, a bar for each hour and the top 5 apps](images/screen-time-widget.png)

Tapping it opens Screen time. It changes when Avchetan reads the phone's time or syncs, so it can be a little behind, and starts again at midnight.

**With the [app lock](app-lock.md) on**, it says *Locked: tap to open*, because anyone can see your home screen. To show more, open **More → Screen time settings** and choose **Total only** or **Top 5 apps** under **Screen time widget**. With **Total only**, goals about an app or a project stay hidden too. The choice counts for as long as the app lock is turned on, even just after you unlocked Avchetan.

If the widget says *Open Avchetan to see today*, or tapping it does nothing (for example after **Force stop**), open Avchetan once.

## The settings

All in **Settings → Screen time** on the PC:

- **When it records:** **Always**, or **Only these hours**: tick the days and set a start and an end, for example Monday to Friday from 09:00 to 19:00. An end earlier than the start runs past midnight (22:00 to 02:00). Outside these hours nothing is recorded, not even kept in memory.
- **Count me as away after:** 1, 3 (the default), 5 or 10 minutes without keyboard or mouse. While you're away nothing counts, and the time counts only up to your last keypress or mouse move, not up to when Avchetan noticed.
- **Apps that count while you watch:** calls and videos keep counting without keyboard or mouse while they are in front. The list starts with Zoom, Microsoft Teams, VLC and Media Player; add an app by its program file (for example `Zoom.exe`), or from the apps you used the shortcut over lately. A call or video in a **browser** tab can't be told apart from reading, so it counts as away after the cutoff; set a longer cutoff if that matters to you.
- **Keep the project name from these apps' titles:** VS Code, Cursor, VSCodium, Visual Studio, JetBrains IDEs, Android Studio, Figma, Photoshop and Blender, all ticked to start with. For each hour Avchetan keeps the folder, solution or design file their title names, never the file you're editing. Untick an app to keep only its time. No other app's time ever gets a name: not browsers, Office, terminals or chats. With a VS Code profile other than the default, VS Code puts the profile's name in its title where the folder would be, so that name is kept instead; untick VS Code if that isn't useful.
- **Apps that follow your project:** browsers, terminals, Explorer, Notepad, Teams and Slack to start with (add or remove any). A visit to one of these whose window has no [rule](capture-on-windows.md#window-context-and-rules) or [recognition word](capture-on-windows.md#tag-and-project-pages) of its own counts for the project you were on just before, if it lasts **up to 10 minutes** (or 5, 15, 30, or never). A longer visit stays *No project*, so an evening of videos after work isn't counted as work. A window with its own rule or word keeps its project. The time of a short visit still going is saved a little later, when the visit ends.
- **Suggest projects for browser time** (from v0.10.1, ticked to start with): notes the minutes on the work sites above, and suggests a word when a browser has a lot of time with no project ([Browser time](#browser-time)). Unticking it stops both and deletes those minutes, and so does turning screen time off.
- **A focus block is at least:** 25 minutes by default (10 to 120). Short visits to other apps, up to 2 minutes in all, don't end a block and don't count toward it.
- **Save every:** 15 minutes by default, any whole number from 1 to 60. Avchetan also saves when you lock the PC, when it goes to sleep, when you pause it or quit Avchetan, and at midnight. If Avchetan stops suddenly, at most the time since the last save is lost. A shorter time means your phone sees screen time sooner; a longer one means fewer writes and syncs.

Locking the PC (Windows key + L) or letting it sleep stops counting until you're back.

These work whether or not this PC records:

- **Ignored apps:** the apps you chose **Ignore app** for, the same list on every device. **Take off** counts the app again from now on; the time deleted when you ignored it doesn't come back.
- **Goals:** how much time you want on an app, a project or your screens each day ([Goals](#goals)).
- **Suggestions:** apps, or folders in an editor, with more than 2 hours and no project in the last 7 days, each with **Link** and **Not this app** (or **Not this name**) ([Link an app to a project](#link-an-app-to-a-project)). A browser asks for a word instead ([Browser time](#browser-time)).
- **Delete screen time…:** choose **These days** (from one date to another) or **Everything**, then **Delete**. It deletes the screen time on all your devices, from every PC and the phone. Activities you logged from focus blocks stay.

## Pause it, or forget the last hour

Right-click the tray icon:

- **Pause window context and screen time for 1 hour** pauses both. While paused, the item reads **Resume window context and screen time (paused until 14:30)**; click it to resume early. It turns back on by itself. With screen time off, the item pauses only window context.
- **Forget the last hour** drops everything screen time recorded on this PC in the last hour, whether it was saved yet or not. It is greyed out while screen time is off.

## The Screen time card on Today

Each day on **Today** on the PC and the phone has a **Screen time** card with the day's total from all your PCs and your phone; each device shows the others' time once it has synced. With both, a line under the total gives each part: *PC 4 h 40 min · Phone 1 h 30 min*. The total adds them, so an hour spent on both at once counts twice. Click or tap it to open it. On the PC, **Insights → Screen time** (on the phone **More → Screen time**, or **Insights** in the grouped tabs) shows the same card already open, with ← and → (and the date, on the PC) to go back through earlier days:

- **A bar for each hour**, the PC's time at the bottom and the phone's on top. Point at an hour (tap it on the phone) to read its minutes. From v0.10.2, hours are kept for 90 days: an older day shows *Hours are kept for 90 days.* instead of the bars, and everything else (totals, apps, projects, names, late time, focus blocks) stays the same.
- **Projects first**, each with a bar, then **No project** with its first apps in brackets. Click a line to see its apps and their minutes, the phone's under **Phone**. Under an editor, an IDE or a design tool, the line also lists its [names](#the-settings) with their minutes, for example *avchetan 2 h 10 min · client-site 40 min*.
- **Focus:** each focus block with its times, its project (or its app) and how long it was. **Log as activity** makes a normal activity from it, such as *Focused on Engineering, 10:05–11:40*, with its minutes, in the project's usual category (or **Work**). No AI is used. The block then says **Logged ✓**. If you delete that activity, the block shows **Log as activity** again.
- **Late:** the time on screen from 23:00 to 04:00 the next morning.
- **Delete this day's screen time** asks first, then deletes the day's screen time on all your devices. Activities you logged from focus blocks stay.

![The PC's Screen time page: the day's total for PC and phone, three goals with one passed, a bar for each hour, projects, and the apps with no project, each with Assign to project, Set a goal and Ignore app](images/screen-time-windows.png)

From an app's line (on the phone, tap the app first):

- **Ignore app** asks first. Avchetan then stops counting that app, and its past screen time and its goals are deleted on all your devices.
- **Set a goal** makes a [goal](#goals) for that app. A project's goal is under its apps.
- **Assign to project** (for an app under **No project**): choose a project. From then on, that app's time counts for it (this adds a [rule](capture-on-windows.md#window-context-and-rules), listed under **Settings → Capture box → Window context → Rules**). If the app has time with no project in the last 7 days, Avchetan asks: *Also give the last 7 days of Figma (3 h 20 min) to Design?* **Yes** moves only time that had no project, and never the hour that's going on now.
- **For an app with names** (an editor with several folders open over the day), Assign to project first asks what should count: **Only "client-site", in any app** (chosen to start with) or **Any Visual Studio Code window**. *Only "client-site"* adds *client-site* to the project's [Recognised by](capture-on-windows.md#tag-and-project-pages) words, so the editor's folder, the GitHub tab and the terminal all count. *Any … window* makes the project that app's default, as before. The 7-day offer then moves only the time of that name, or of the whole app.

A day with no screen time has no card. If screen time is off, today on the PC shows **Screen time is off** with **Turn on**.

## Goals

From v0.10.1 you can say what you want from your screen time: *YouTube at most 30 min a day*, *Engineering at least 3 h a day*, *All screens at most 6 h a day*. Avchetan shows how far you are. It never blocks an app.

1. Open **Settings → Screen time** on the PC, or **More → Screen time settings** on the phone, and find **Goals**.
2. Choose **Add a goal…**.
3. Choose what it's about: **An app** you used in the last 30 days, **A project**, or your **Total** on all screens, the PC or the phone.
4. Choose **At most** or **At least**, and the hours and minutes.
5. Choose **Save goal**.

Or start from the Screen time card: open a project, then **Set a goal for** the project under its apps, or on an app's line (on the phone, tap the app first).

**Check it worked:** once today has screen time, today's Screen time card shows the goal under its total, even while the card is closed: *YouTube 24 of 30 min*. Over a limit it reads *34 of 30 min, 4 min over*; a goal you got to reads *reached*.

- **Every day:** a goal counts each calendar day from midnight, weekends too. Only today's card shows goals.
- **On all your devices:** goals sync, and count the time from your PCs and your phone once it has synced.
- **An app on both:** a goal for a PC app also counts the phone's app of the same name. A goal for the phone's app counts only the phone.
- **Websites can't have a goal.** *YouTube* means the phone's app, not a browser tab.
- **To change or remove one,** choose **Change** in the list, or **Change goal** on the card.
- **Where it shows:** each goal in the list has three switches: **On the card**, **On the phone's widget** (both on to begin with) and **Notify me** (off).
- **If its project is archived,** the goal is hidden and comes back with the project. Ignoring an app deletes its goals.

### Be told when you pass or reach a goal

1. In the list of goals, turn on **Notify me** for the goal.
2. On the phone, allow notifications if Android asks. If you turned it on on the PC, open the list on the phone once and tap **Allow notifications**.

You then get *YouTube: 34 min today, over your 30 min* or *Engineering: 3 h today, goal reached*, at most once a day for each goal on each device. Clicking it opens Screen time.

- **Which device tells you:** the one you're using, when its own time counts toward the goal. A goal that counts both your PC and your phone can tell you once on each; a goal for a phone app only on the phone.
- **It isn't instant.** The PC looks each time it saves (every 15 minutes, or what you chose under **Save every**), the phone about every 15 minutes, or later when Android delays it.
- **With the [app lock](app-lock.md) on,** it names nothing: *A screen time goal was passed*.
- **Nothing comes on the phone?** Open Android's **Settings → Apps → Avchetan → Notifications** and turn them on.

If your devices sync, update the PC that runs the hub first: an older hub doesn't know goals, so they wait on your device until it is updated.

## In the brief, the weekly review and Ask

- **Daily brief:** an **On screen** line with the day's total (and the PC's and the phone's part, when both counted), projects, focus blocks and time after 23:00 ([Daily brief](daily-brief.md)). From v0.10.1, projects with time you didn't log show under it, with **Log** for their focus blocks.
- **Your week:** the week's time on screen in the first lines, and a bullet with the week by project, focus blocks and each night after 23:00.
- **Ask:** Avchetan answers these itself, without the AI: *How much screen time did I have today?* (or yesterday, this week, last month…), *How long was I in Visual Studio Code this week?* (the app's name as Avchetan shows it), *How long on Engineering last week?*. Other questions about a day or a period get its screen time among the facts the AI reads.

**What the AI sees:** totals, projects, focus blocks and late time go to whichever model you use. **App names** go only to a model on your own computer (Ollama), as with private entries; a cloud model never sees which apps you used. The project names read from titles go to no model, not even Ollama. The brief's **On screen** line never names an app, because it syncs with the brief.

## Trends, patterns and project pages

- **Trends:** pick **screen time** or **screen time after 23:00** as the number ([Trends](capture-on-windows.md#trends)). Each bar adds up the minutes from every PC and the phone. Time after midnight counts for the evening before, the same as on the card. Click a day's bar to open that day on **Today**, where its apps are.
- **Patterns:** the weekly review can find screen time going with how you felt, for example *45 min or more on screen after 23:00 the night before* on days you wrote low energy, *6 h or more on screen*, or *2 focus blocks or more*. As with any pattern, it needs at least 3 days, and it compares only days that have screen time.
- **Project pages:** a project shows its screen time beside its logged time: *screen time: 6 h this month · 40 h in all*.

## Link an app to a project

When an app has more than 2 hours with no project in the last 7 days, today's Screen time card asks: *You spent 3 h 20 min in Figma in the last 7 days. Link it to a project?* A name counts on its own too: *You spent 2 h 30 min in Visual Studio Code on "client-site" in the last 7 days, with no project. Link it to a project?* When a project's name looks the same (*Client Site*, ignoring case, spaces and dashes), the card asks *Is it Client Site?* instead.

- **Link** (or **Link to Client Site**) opens **Assign to project** for that app or name, with the project already chosen when one looks the same, and the offer to move its last 7 days.
- **Not this app** or **Not this name** stops asking about it on this device.
- A name one of your projects already recognises isn't suggested.

The card shows one suggestion at a time; on the PC, **Settings → Screen time → Suggestions** lists them all. The phone's card asks too, except about the PC's browsers.

### Browser time

A browser is rarely for one project, so from v0.10.1 the PC suggests a **word** for it instead: *You spent 3 h 20 min in Edge with no project in the last 7 days, 1 h 40 min of it on GitHub. Link GitHub to a project?*

1. Choose **Link**. If no work site had 30 minutes or more, the card asks *Which word in the tab titles means a project?* and the button is **Choose a word**.
2. Keep the site's name, or type another word that shows in the project's tab titles. If you use the site for several projects, a narrower word is better, such as a repository's or a client's name.
3. Choose the project, then **Link**.

The word becomes one of the project's [recognition words](capture-on-windows.md#tag-and-project-pages), so it works in every app, and you can change it on the project's page. It counts **from now on**: Avchetan doesn't keep titles, so it can't tell which of the earlier hours to move, and they stay under *No project*. It asks about browsers again only after 2 more hours with no project.

**Not this app** stops asking about that browser on this PC.

## Why some numbers look the way they do

- **Short visits:** a glance at an app of under 15 seconds counts in its time, but not as a switch.
- **When the clocks go back,** the repeated hour is one hour in screen time, so it can show up to 2 hours.
- **A window run as administrator** shows as **Unknown app**: Windows doesn't say which program it is.
- **Away just after a browser or terminal:** a visit to an [app that follows your project](#the-settings) waits for the next window to know its project, so if you step away right after one, the card can look a few minutes short until you're back. Locking the PC, sleep, quitting and midnight settle it at once.
- **After Avchetan restarts,** a focus block that was going on starts again from that moment.
- **Trends and patterns put late time on different days.** Trends count it for the evening, like the card. A pattern compares it with the next day, because that's the day it might change.
