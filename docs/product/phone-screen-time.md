# The phone's screen time, app icons and update notices (v0.10.0)

**Status:** complete, released 2026-12-27 ([v0.10.0](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.10.0)). Planned in detail 2026-12-26 ([R45](../open-questions.md#resolved)), building on [R31](../open-questions.md#resolved)–[R34](../open-questions.md#resolved). Roadmap: [v0.10.0](../roadmap.md#v0100--the-phones-screen-time). The rest of the old v0.10.0 (goals, unlogged time in the brief, help with browser time, folding old hours, Find my PC over Bluetooth) is [v0.10.1](../roadmap.md#v0101--screen-time-goals-and-find-my-pc), planned in detail after this ships. Architecture: [ADR-0041](../decisions/0041-app-icons-synced-table.md) (app icons); screen time itself is [ADR-0038](../decisions/0038-screen-time-hourly-buckets.md) and the [v0.8.0 spec](screen-time.md).

## Why

Screen time today is the PC's only. The phone is where a lot of the day's screen time goes, and its card shows only what the PCs recorded. Apps show as names with no icon, which makes a long list slow to read. And nobody hears about a new version unless they watch the GitHub page.

## What's in it

1. **The phone records its own screen time** from Android's usage events, into the same hourly tables, with its own device ID.
2. **The card shows both:** *6 h 10 min on screens: PC 4 h 40 min · Phone 1 h 30 min*.
3. **Phone time goes to projects by app**, as on the PC.
4. **App icons** wherever an app is shown, on both apps, synced.
5. **A Screen time widget** on the phone's home screen.
6. **"New version available"** on both apps.

## 1. Recording on the phone

- **Android's usage events** (`UsageStatsManager.queryEvents`) through a new local Expo module, `apps/mobile/modules/screen-usage` (no new dependency). An app's time runs from when it comes to the front until another app does or the screen turns off. Watching a video counts: Android doesn't say whether you are touching the screen.
- **Usage access** is a special permission you turn on by hand in Android's settings. The app explains it in a sentence and opens the right page (`Settings.ACTION_USAGE_ACCESS_SETTINGS`); coming back, it checks again.
- **When it reads:** at the background task (as sync does) and each time the app is opened, from where it stopped (a device setting, `screen.phone_read_until`) to now. The current hour is read again each time, and a write adds only what is new, as the PC's writes do ([screen time §5](screen-time.md#5-data-model)).
- **Android keeps about a week of events.** A phone that doesn't run Avchetan for longer leaves a gap; the card says *The phone didn't record from 2 March to 9 March* instead of showing nothing as if nothing was used (on the phone's own card; the hole isn't synced).
- **The same tables, the same rules:** `screen_buckets` rows with the phone's device ID; `app` is the package name (`com.slack`), `app_name` Android's label (*Slack*). No titles exist on the phone, so there are no context names (ADR-0039) and no focus blocks (those come from long unbroken PC work; the phone's day is many short visits).
- **Not counted:** the home screen, Android's own screens (System UI, the lock screen, permission questions), and Avchetan itself. These are a built-in list, not rows in ignored apps, so they never show up anywhere. Keyboards need no entry: Android never reports one as the app in front.
- **Password managers record nothing at all**, not even their name, as on the PC (decided 2026-12-27). The phone starts with its own list of them (1Password, Bitwarden, Dashlane, LastPass, KeePass apps, Proton Pass, Keeper, NordPass, Enpass, RoboForm, Samsung Pass), kept in the device setting `screen.phone_never_apps`.
- **It starts when you turn it on.** Android still has events from before, and from any time it was off, but they are never read into your screen time. The same goes for time while *Usage access* was off in Android's settings (changed in the Day 8 review: it used to be read once access was back).
- **Ignored apps** (the synced list) work on the phone too: an ignored app's time is never written.

## 2. The card

- **The day's total adds the devices** (R45): *6 h 10 min on screens: PC 4 h 40 min · Phone 1 h 30 min*. Time is kept per hour, so using both at once can't be taken out exactly; each part stays honest, and the total can be more than the hours you were awake.
- **Hour bars stack** the PC and the phone in two shades of the chart colours, the PC always at the bottom, so the shade is never the only sign; pointing at an hour (tapping it on the phone) says its minutes. An app's own name tells the devices apart (`com.slack`, `slack.exe`), because hours carry no kind of device.
- **Apps list** gains a *Phone* part under the PCs', each app with its icon, time and project.
- The weekly review, Trends and the brief read the same rows, so they include the phone's time without changes; the brief's line names the devices (*on screens: PC 4 h, phone 1 h 30 min*).

## 3. Projects for phone apps

- **App rules work on the phone** (R45): a rule *Slack → Engineering* gives the phone's Slack time to Engineering. Title and folder rules don't apply there (the phone has no titles). A rule made on the PC names a program file (`slack.exe`), so it covers the phone's app whose label is the same name; a rule for the phone's app itself comes first. When the names differ (`msedge.exe`, *Edge*), use Assign to project.
- **Assign to project** on the card works for phone apps, as for the PC's.
- **Apps that follow your project** (v0.8.1) work on the phone the same way: a following app's visit takes the project of the phone's visit before it. The phone has its own fixed list (the usual browsers, file managers and notes, Teams and Slack; `PHONE_FOLLOW_APPS`) and follows only a visit that ended no longer ago than a short visit may last (10 minutes), because its visits can be hours apart. A short visit still going is counted at the next read.

## 4. Turning it on

- **A card on Today, once** (R45), on a phone that has never turned it on: *See your phone's screen time too? It stays on your devices; Avchetan sees which app was open, never what was in it.* **Turn on** opens Usage access, and coming back shows the settings screen, which says whether it worked; **Not now** hides the card for good.
- **More → Screen time** (a new settings screen) holds the switch, the ignored apps (add from the phone's apps, remove), and the widget's lock setting (§6). Usage access turned off in Android shows *Usage access is off* with **Open settings**.
- Not added to first-run setup, which stays short.

## 5. App icons

- **Every app shows its icon** on both apps: the Screen time card, ignored apps, the rule suggestions, the apps that count while you watch, and the widget. An app with no icon yet shows a coloured circle with its first letter.
- **Each device saves its own apps' icons**: the phone from Android (`PackageManager`), the PC from each program's file while the collector records it (read each time its time is saved, a few milliseconds, and stored only when changed). Some Store apps, such as Photos, keep no icon in their program file; they show the letter. The program's path stays in memory. The icons go into a new synced table, `app_icons`, so the phone shows the PC's apps with their real icons and the other way round ([ADR-0041](../decisions/0041-app-icons-synced-table.md)).
- **48 px PNG**, at most 8 KB each (R33 said 32 px; 48 stays sharp on a phone screen at the size shown, and is still a few KB). An icon is saved once and again only when it changes.

## 6. The Screen time widget

As decided in R32 and R33, made like the Quick capture widget ([Android widget](android-widget.md)), no new dependency:

- **Large (4×2):** today's total in large type, a bar for each hour, and the top 5 apps from the phone and the PCs, each with its icon and time.
- **Small (2×2 or 4×1):** the total and the top 3 apps. One row high has no room for names: each app is its icon with its time (a screen reader still says the name).
- **One widget, not two:** *Avchetan · Screen time* in the phone's widget picker, 4×2 when added; dragging its edges changes it to the small form.
- **With the app lock on**, a setting in More → Screen time decides what it shows while locked: **Hide it** (the default, *Locked: tap to open*), **Total only**, or **Top 5 apps**. Without the app lock it always shows the top apps. The choice counts for as long as the app lock is *turned on*, not only once it has locked itself: the home screen shows only while Avchetan is closed, and nothing runs then to change the widget when the minute is up. The Quick capture widget works the same way.
- **Refreshes** when the app reads the phone's time, after a sync, and at midnight, as the capture card does. Tapping it opens Screen time. After midnight it says *Nothing yet today* until the app has read the new day.

## 7. "New version available"

- **Once a day**, each app asks GitHub Releases for the latest version number (`GET /repos/…/releases/latest`), sending nothing about you; an anonymous request, like opening the page.
- **A newer version** shows one quiet line at the top of Today: *Avchetan 0.10.1 is out.* **Download** opens the release page, **How to update** the update steps, and **Not now** hides the line until the next version. Settings → General → About (PC), More's footer and More → About (phone) say it too, also after **Not now**.
- **On by default**, offered in setup (a switch on the last step; on the phone, on the Welcome screen with the app lock), and **Check for new versions** in Settings → General (PC) and More → About (phone).
- Installing stays manual until the app is code-signed. Nothing is downloaded.
- The app checks while its window (PC) or Today (phone) is open, and never before setup is done, so the switch comes first. The PC's Rust shell allows this one GitHub address and no other.
- A failed check (offline, GitHub down) says nothing and tries the next day.

## Privacy

- The phone keeps the app, its label and the minutes, never what was on screen; Android gives nothing more.
- Icons are pictures of apps you have installed: they sync like app names do, and only to your own devices and hub.
- The update check sends an ordinary request to GitHub with no data about you; turn it off in Settings.
- The widget's day is kept in the app's private storage, outside the database, because Android draws the widget without the app. It holds only what the widget may show: with the app lock on and *Hide it*, no time and no app.
- Logs keep counts and durations only (rule 11).

## Plan

v0.10.0, one PR per day, merged before the next (decided 2026-12-26, [R45](../open-questions.md#resolved)):

1. ✅ (2026-12-27) **ADR-0041 and the `app_icons` table:** both dialects, a migration each, the repository and sync, the parity test; the core reader that turns usage events into hourly buckets (pure, with tests for the hour edges, screen off, ignored and built-in apps, the gap).
2. ✅ (2026-12-27) **The phone's `screen-usage` module:** usage access check and the settings page, reading events, app labels and icons; reading at the background task and on opening, from `screen.phone_read_until`.
3. ✅ (2026-12-27) **The phone's time on the card and in projects:** both parts and the stacked bars on both apps, app rules, Assign and follow for phone apps, the brief's line; the Today card and More → Screen time.
4. ✅ (2026-12-27) **The PC's icons:** taking each program's icon from its file while the collector records it, as a 48 px PNG (Rust; encoded with the `png` crate Tauri already brings, simpler and safer than calling Windows' encoder).
5. ✅ (2026-12-27) **Icons everywhere:** the card, the settings lists and the suggestions on both apps, with the first-letter fallback.
6. ✅ (2026-12-27) **The Screen time widget:** both sizes, the lock setting, refreshing.
7. ✅ (2026-12-27) **"New version available":** the daily check on both apps, the line on Today, setup's switch and the setting.
8. ✅ (2026-12-27) **The guide, privacy and a review:** *Updating to v0.10.0* (the hub first: a new synced table), the Screen time guide's phone part, the privacy page, screen-reader names, screenshots. The review found and fixed: time used while Usage access was off was read once it came back; saving a setting as `null` failed; the card had no help for Android's *Restricted setting* (grey switch); Ask's answer about one app didn't say which part was the phone's.
9. ✅ (2026-12-27) **Test build and release** (version 0.10.0; test build 1 is Release run 52083224560, tried on the PC and the phone).

## Not in v0.10.0

Goals and soft limits, unlogged time in the brief, help with browser time, folding old hours into days, and Find my PC over Bluetooth: [v0.10.1](../roadmap.md#v0101--screen-time-goals-and-find-my-pc). Screen time on an iPhone (Avchetan is Android only).
