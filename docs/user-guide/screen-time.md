# Screen time

Avchetan can count how long each app is in front on your PC, hour by hour and by project, and notice the stretches you spend focused on one thing. It is **off until you turn it on**.

## What is kept, and what isn't

- **Kept:** for each hour, how long each app was in front (for example *Visual Studio Code, 10:00–11:00, 42 minutes*), how many times you switched to it, the project your [window rules](capture-on-windows.md#window-context-and-rules) give it, and **focus blocks**: stretches of 25 minutes or more on one project or app.
- **Never kept:** window titles (which page, which document, which chat). Avchetan looks at a title only for a moment, to match your rules, and then forgets it.
- **Never recorded at all:** the apps under **Never note these apps** in **Settings → Capture box → Window context** (password managers to start with), Avchetan itself, the desktop and the taskbar.
- Screen time is stored like your entries: on your PC, and on your hub and your phone when they sync. It counts as your data in exports and backups.

## Turn it on

After updating to v0.8.0, **Days** asks once: *Avchetan can count how long you spend in each app. Turn on?* Choose **Turn on**, or **Not now** to leave it off.

Any time later:

1. Open Avchetan from the tray and go to **Settings → Screen time**.
2. Tick **Record screen time on this PC**.

Untick it to stop. What was already recorded stays until you delete it.

## The settings

All in **Settings → Screen time**:

- **When it records:** **Always**, or **Only these hours**: tick the days and set a start and an end, for example Monday to Friday from 09:00 to 19:00. An end earlier than the start runs past midnight (22:00 to 02:00). Outside these hours nothing is recorded, not even kept in memory.
- **Count me as away after:** 1, 3 (the default), 5 or 10 minutes without keyboard or mouse. While you're away nothing counts, and the time counts only up to your last keypress or mouse move, not up to when Avchetan noticed.
- **Apps that count while you watch:** calls and videos keep counting without keyboard or mouse while they are in front. The list starts with Zoom, Microsoft Teams, VLC and Media Player; add an app by its program file (for example `Zoom.exe`), or from the apps you used the shortcut over lately. A call or video in a **browser** tab can't be told apart from reading, so it counts as away after the cutoff; set a longer cutoff if that matters to you.
- **A focus block is at least:** 25 minutes by default (10 to 120). Short visits to other apps, up to 2 minutes in all, don't end a block and don't count toward it.
- **Save every:** 15 minutes by default, any whole number from 1 to 60. Avchetan also saves when you lock the PC, when it goes to sleep, when you pause it or quit Avchetan, and at midnight. If Avchetan stops suddenly, at most the time since the last save is lost. A shorter time means your phone sees screen time sooner; a longer one means fewer writes and syncs.

Locking the PC (Windows key + L) or letting it sleep stops counting until you're back.

These two work whether or not this PC records, and change every device:

- **Ignored apps:** the apps you chose **Ignore app** for. **Take off** counts the app again from now on; the time deleted when you ignored it doesn't come back.
- **Delete screen time…:** choose **These days** (from one date to another) or **Everything**, then **Delete**. It deletes the screen time on all your devices, from every PC. Activities you logged from focus blocks stay.

## Pause it, or forget the last hour

Right-click the tray icon:

- **Pause window context and screen time for 1 hour** pauses both. While paused, the same item says until when and resumes early. It turns back on by itself.
- **Forget the last hour** drops everything screen time recorded on this PC in the last hour, whether it was saved yet or not.

## The Screen time card on Days

Each day on **Days** has a **Screen time** card with the day's total from all your PCs, on the PC and on your phone (the phone shows the PC's time once it has synced; it doesn't count its own). Click or tap it to open it:

- **Projects first**, each with a bar, then **No project** with its first apps in brackets. Click a line to see its apps and their minutes.
- **Focus:** each focus block with its times, its project (or its app) and how long it was. **Log as activity** makes a normal activity from it, such as *Focused on Engineering, 10:05–11:40*, with its minutes, in the project's usual category (or **Work**). No AI is used. The block then says **Logged ✓**. If you delete that activity, the block shows **Log as activity** again.
- **Late:** the time on screen from 23:00 to 04:00 the next morning.
- **Delete this day's screen time** asks first, then deletes the day's screen time on all your devices. Activities you logged from focus blocks stay.

From an app's line (on the phone, tap the app first):

- **Ignore app** asks first. Avchetan then stops counting that app, and its past screen time is deleted on all your devices.
- **Assign to project** (for an app under **No project**): choose a project. From then on, that app's time counts for it (this adds a [rule](capture-on-windows.md#window-context-and-rules), listed under **Settings → Capture box → Window context → Rules**). If the app has time with no project in the last 7 days, Avchetan asks: *Also give the last 7 days of Figma (3 h 20 min) to Design?* **Yes** moves only time that had no project, and never the hour that's going on now.

A day with no screen time has no card. If screen time is off, today on the PC shows **Screen time is off** with **Turn on**.

## In the brief, the weekly review and Ask

- **Daily brief:** an **On screen** line with the day's total, projects, focus blocks and time after 23:00 ([Daily brief](daily-brief.md)).
- **Your week:** the week's time on screen in the first lines, and a bullet with the week by project, focus blocks and each night after 23:00.
- **Ask:** Avchetan answers these itself, without the AI: *How much screen time did I have today?* (or yesterday, this week, last month…), *How long was I in Visual Studio Code this week?* (the app's name as Avchetan shows it), *How long on Engineering last week?*. Other questions about a day or a period get its screen time among the facts the AI reads.

**What the AI sees:** totals, projects, focus blocks and late time go to whichever model you use. **App names** go only to a model on your own computer (Ollama), as with private entries; a cloud model never sees which apps you used. The brief's **On screen** line never names an app, because it syncs with the brief.

## Why some numbers look the way they do

- **Short visits:** a glance at an app of under 15 seconds counts in its time, but not as a switch.
- **When the clocks go back,** the repeated hour is one hour in screen time, so it can show up to 2 hours.
- **A window run as administrator** shows as **Unknown app**: Windows doesn't say which program it is.
- **After Avchetan restarts,** a focus block that was going on starts again from that moment.
