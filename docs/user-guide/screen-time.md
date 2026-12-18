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

## Pause it, or forget the last hour

Right-click the tray icon:

- **Pause window context and screen time for 1 hour** pauses both. While paused, the same item says until when and resumes early. It turns back on by itself.
- **Forget the last hour** drops everything screen time recorded on this PC in the last hour, whether it was saved yet or not.

## Why some numbers look the way they do

- **Short visits:** a glance at an app of under 15 seconds counts in its time, but not as a switch.
- **When the clocks go back,** the repeated hour is one hour in screen time, so it can show up to 2 hours.
- **A window run as administrator** shows as **Unknown app**: Windows doesn't say which program it is.
- **After Avchetan restarts,** a focus block that was going on starts again from that moment.
