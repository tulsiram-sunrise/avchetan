# Screen time goals, unlogged time, browser help, Find my PC, and folding old hours (v0.10.1, v0.10.2)

**Status:** v0.10.1 (§1–4) complete, released 2026-12-28 ([v0.10.1](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.10.1)); v0.10.2 (§5–6) complete, released 2026-12-29 ([v0.10.2](https://github.com/tulsiram-sunrise/avchetan/releases/tag/v0.10.2)). Planned in detail 2026-12-27 ([R46](../open-questions.md#resolved)), building on [R34](../open-questions.md#resolved) and [R45](../open-questions.md#resolved). Roadmap: [v0.10.1](../roadmap.md#v0101--screen-time-goals-and-find-my-pc) and [v0.10.2](../roadmap.md#v0102--folding-old-screen-time). Architecture: [ADR-0042](../decisions/0042-screen-goals-synced-table.md) (goals), [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md) (folding and the purge). Screen time itself: [v0.8.0](screen-time.md), [v0.8.1](screen-time-projects.md), [v0.10.0](phone-screen-time.md).

## Why

Screen time now covers the PC and the phone, but it only looks back. You can't say what you want from it, the brief doesn't notice hours of work you never wrote down, and browser time mostly stays under *No project*. Separately, a phone on an office or hotel network can lose the PC when its address changes. And hourly rows pile up for years when only daily totals matter.

## What's in it

| Release | What |
|---|---|
| v0.10.1 | [Goals and soft limits](#1-goals-and-soft-limits), [unlogged time in the brief](#2-unlogged-time-in-the-brief), [help with browser time](#3-help-with-browser-time), [Find my PC over Bluetooth](#4-find-my-pc-over-bluetooth) |
| v0.10.2 | [The purge of old deleted screen time](#5-the-purge-v0102) and [folding old hours into days](#6-folding-old-hours-into-days-v0102) |

## 1. Goals and soft limits

*YouTube at most 30 min a day*, *Engineering at least 3 h*, *All screens at most 6 h*. Nothing is ever blocked.

- **About** an **app**, a **project**, or the **total** (all screens, only the phone, or only the PC).
- **At most** or **at least**, a number of minutes, for a calendar day. A goal counts **every day**; there are no weekdays and no weekly goals.
- **An app goal** made for a PC program also counts the phone's app of the same name (*Slack*), as [app rules do](phone-screen-time.md#3-projects-for-phone-apps). A site inside a browser can't be a goal: *YouTube* counts the phone's app, not a browser tab, and the form says so.
- **Where it is set:** **Settings → Screen time → Goals** (PC) and **More → Screen time → Goals** (phone), and **Set a goal** on an app or project on the card. Goals sync.
- **Each goal has three switches:** on the card (on), on the widget (on), and a notification (off).

**On the card**, today only, as past days had other goals: *YouTube 24 of 30 min*, *Engineering 1 h 10 min of 3 h*. A passed limit reads *34 of 30 min, 4 min over*, a reached goal *reached*; words and a mark, never colour alone. An at-least goal that isn't reached is shown as progress, never as missed, because goals run on weekends too.

**On the widget**, the wide form gives up to two goals the place of the last app rows; the small forms show only a total goal (*4 h 10 min of 6 h*). While the app lock hides things, goals follow the widget's setting: *Hide it* shows none, *Total only* shows only total goals. The wide form takes the first two goals of the list; the small ones the goal for all screens, or else the first total goal (*Phone 24 of 30 min*).

**The notification** comes once a day per goal, when an at-most goal is passed (*YouTube: 34 min today, over your 30*) or an at-least goal is reached (*Engineering: 3 h today, goal reached*).
- Each device you use tells you, once: a device notifies when its own newly recorded time counts toward a goal that is now passed or reached. So nothing is missed when synced time took the total past the number, a goal that counts both devices can notify once on the PC and once on the phone, and one about a phone app notifies only on the phone. (Decided while building, 2026-12-27; the plan had only the device whose time crossed the number.)
- It is not instant: the PC checks each time it saves (every 15 minutes by default) and the phone each time it reads its usage (about every 15 minutes in the background, later when Android delays it).
- With the app lock turned on, it names nothing: *A screen time goal was passed*.
- Clicking or tapping it opens Screen time.
- The phone asks for permission to notify when a goal's switch is turned on there; refused, the switch stays off. When it was turned on on the PC, the phone's list of goals offers **Allow notifications**.
- It doesn't depend on **Ring for reminders on this device**.

**When its subject goes:** ignoring an app deletes its goals; an archived or deleted project's goals are hidden and come back with it.

## 2. Unlogged time in the brief

In the brief card, under **On screen**:

```
Engineering: 4 h on screen, 1 h logged
  10:05–11:40  1 h 35 min   [Log]
  14:10–15:20  1 h 10 min   [Log]
```

- **A project is listed** when it has at least 30 minutes more on screen (PCs and phone) than logged that day. *Logged* adds the `duration_min` of that day's activities in the project.
- **Its focus blocks that aren't logged yet** each get **Log**, the same write as on the card (`screen.logFocusBlock`). Phone time and short visits have no block, so they count in the line but have no button. A project with nothing logged reads *no time logged*; archived projects aren't listed.
- **Drawn live from the device's own data**, like the brief's rolled-over tasks. It isn't part of the saved brief and no model sees it, so it updates as you log, also in briefs the hub made, and it needs no new prompt version. It shows under a brief without a saved *On screen* line too.
- Blocks without a project stay on the Screen time card. Work written down without a duration can't be compared, and the guide says so.

## 3. Help with browser time

Today's suggestion offers to link the whole browser to one project, which is rarely right. For a PC browser (Brave, Chrome, Edge, Firefox and the others in `BROWSER_APPS`) with more than 2 hours and no project in 7 days, it offers a word instead:

> *You spent 3 h 20 min in Edge with no project in the last 7 days, 1 h 40 min of it on GitHub. Link GitHub to a project?*

- **A built-in list of work sites** (`packages/core/src/screen-time/work-sites.ts`): GitHub, GitLab, Bitbucket, Jira, Confluence, Linear, Notion, Trello, Asana, Figma, Miro, Google Docs, Sheets and Slides, Stack Overflow. Nothing personal is on it: no mail, chat, video, bank or health sites.
- **Titles are still never stored.** While a browser session is being counted, its title is checked in memory against the list. A site counts only as a part of the title on its own (*… · GitHub - Google Chrome*, not *Linear algebra*), and private windows are skipped. Edge's *and 3 more pages* after the page's title is left out first (in English only, so with several tabs in an Edge in another language the site may go unnoticed). Only the site's name and its minutes per hour, for time with no project, are kept, **on this PC only**, for 7 days (device setting `screen.site_time`). They don't sync, no model sees them, and they aren't in the export.
- **Link** makes the site's name a [recognition word](screen-time-projects.md#2-projects-recognise-themselves-decided-2026-12-24) of the project you pick, so it works in every browser. You can type a narrower word first (*avchetan* instead of *GitHub*), which is better when a site serves several projects.
- **No listed site with 30 minutes or more:** the suggestion asks *Which word in the tab titles means a project?*
- **It counts from now on.** Past hours can't be moved, because they don't know their site; the dialog says so. They also stop counting toward the next suggestion (device setting `screen.browser_linked`), so it doesn't ask again right after an answer.
- **Only the PC asks.** The phone doesn't know the sites, so its card leaves PC browsers out.
- **Deleting** a day, a range, everything or the last hour deletes these minutes too, and so does ignoring the browser or turning screen time off. Hours deleted on another device take theirs along at the next start or midnight. **Settings → Screen time → Suggest projects for browser time** turns it off (on by default while screen time is on).

## 4. Find my PC over Bluetooth

For networks where the phone can't find the PC by itself: saved and learned addresses failed, and the network blocks discovery (mDNS). The PC sends its address over Bluetooth Low Energy and the phone listens once.

**It only gives the address.** The phone and PC must still be able to reach each other. When the Wi-Fi keeps devices apart, or they are on different networks, the phone says *Found your PC, but this network doesn't let your phone reach it*, with the ways out: the same Wi-Fi, a hotspot, or [Tailscale](../user-guide/remote-access-tailscale.md).

**On the PC that runs the hub:** **Hub & sync → Let my phone find this PC over Bluetooth**, off by default, shown only when Windows says the Bluetooth adapter can advertise. When on, the PC broadcasts for **5 minutes** (Rust ends it by itself, also when the hub stops):
- after Avchetan starts,
- after the PC gets a new network address,
- when you click **Show this PC to my phone**.

It is never a permanent beacon. The outline's *after a failed sync* is gone, because the hub can't know that a phone failed to reach it.

**On the phone** (Android 12 and newer): **Find my PC nearby** on the Sync screen, also offered when the hub can't be reached. It asks Android only for broadcasts that start with its own hub's version and tag, listens until it hears one and at most 10 seconds, and nothing scans in the background. It isn't shown for a hub reached only over `https://` (a cloud server is never nearby). *Nearby devices* is asked on the first press and declared as not used for location. Older Android versions would need the location permission, so there the button isn't shown. A phone that syncs over Tailscale only hasn't agreed to use a home network's address, so it says the address it found and how to add it. Finding nothing says: *On the PC, click Show this PC to my phone, then try again.*

**What is broadcast** (15 bytes of manufacturer data, fitting a classic 31-byte advertisement):

| Bytes | What |
|---|---|
| 1 | Format version |
| 8 | A tag that changes every 15 minutes: the start of an HMAC of the time window, keyed from the hub's public key, which paired devices hold |
| 4 + 2 | The PC's local IPv4 address and the hub's port |

- A PC on Wi-Fi and a cable has more than one address; each gets its own broadcast at the same time, up to three. The addresses are the ones the hub tells its devices (virtual adapters left out), only private ones, and never Tailscale's.
- The company ID is `0xFFFF`, for data of no registered company.
- The tag is for picking out the right hub, not proof: someone already on the PC's network can ask the hub for its public key and copy the tag.
- The phone ignores tags that aren't its hub's (it tries the time window before and after too, for clocks that differ).
- The address is used only after the hub proves its key there ([ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)), by the same path as an address found by mDNS (`usableLearned`, `findServer`), and is then remembered. An impostor gets nothing.
- Someone nearby can see a local address and port, which reveal nothing outside that network.

**Built with** Windows' `BluetoothLEAdvertisementPublisher` (the `windows` crate already in the tree, more features turned on) and a small local Expo module, `apps/mobile/modules/hub-nearby`, over Android's own scanner. No Bluetooth library is added.

## 5. The purge (v0.10.2)

A deleted row stays as a blanked marker so the deletion reaches every device, and today it stays for good. Folding deletes about ten rows for each one it writes, so without a purge it would make the database bigger. Details in [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md).

- **Only screen time** (`screen_buckets`, `screen_days`, `focus_blocks`). Deleted entries, tasks and everything else keep their markers.
- **The hub removes a marker** once it is 30 days old **and** every paired device has pulled past it. Devices then remove their own copy.
- **A device that doesn't sync holds the purge back**, for as long as it takes. After 90 days the Devices list says *Hasn't synced for 90 days. Remove it if you no longer use it.*; removing it lets the purge go on.
- **Standalone** has nobody to wait for, so the 30 days are enough.

## 6. Folding old hours into days (v0.10.2)

- **After 90 days**, the device that recorded a day replaces its hourly rows by one row per app, project and name, in a new synced table `screen_days`. About a tenth of the rows.
- **Late time keeps two numbers**, the evening (from 23:00) and the early morning (until 04:00). One number wouldn't do: a night's late time is one day's evening plus the next day's morning.
- **What stays the same:** totals, apps, projects, names, late time, trends, patterns, a project's total, focus blocks.
- **What goes:** the hour bars. An older day's card says *Hours are kept for 90 days*.
- **It runs with screen time off too,** as the old hours are still there. A device that syncs folds only within a day of its last pull ([why](../decisions/0043-folding-and-purging-screen-time.md)).
- **A day only partly folded** (the PC's is, the phone's not yet) shows the line too, not half the bars.
- **A PC or phone no longer in use** never folds its own days; they stay hourly and correct.
- The oldest screen time is from December 2026, so the first folding happens in March 2027.

## Privacy

- Goals name apps and projects and sync like the ignored apps do, only to your own devices and hub. No model sees them.
- Site names are kept on the PC for 7 days with their minutes; never a title, an address or a site outside the list.
- Bluetooth is off until you turn it on, on the PC and the phone separately.
- Logs keep counts and durations only (rule 11).

## Plan

One PR per step, merged before the next.

**v0.10.1**
1. ✅ (2026-12-27) **ADR-0042 and the `screen_goals` table:** both dialects, a migration each, the repository, sync, export, the parity test; a goal's progress worked out in core, with tests (the phone's app of the same name, totals per device, archived projects).
2. ✅ (2026-12-27) **Goals on both apps:** the settings list and form, **Set a goal** on the card, progress on the card (shown while it is closed too). The list has the card's switch; the widget's and the notification's come with Step 3.
3. ✅ (2026-12-27) **Goals on the widget and as notifications:** the three switches in the list of goals, the widget's lines and the app lock setting (`screen-widget-goals.ts`), the notification once a day per goal on each device you use (`takeGoalNotices`), Android's permission.
4. ✅ (2026-12-27) **Unlogged time in the brief** on both apps (`unloggedTimeQuery` in core, `brief-on-screen.tsx` in each app).
5. ✅ (2026-12-27) **Browser help:** the site list (`work-sites.ts`), minutes per site (`site-time.ts`), the new suggestion (`browser-suggestions.ts`), the switch, deleting.
6. ✅ (2026-12-27) **The PC's broadcast:** the payload (`packages/sync/src/nearby.ts`), Windows' publisher (`nearby.rs`), the switch and the button (`hub-nearby.tsx`).
7. ✅ (2026-12-27) **The phone's search:** the `hub-nearby` module, the button (`find-my-pc.tsx`), permission, the messages. Tried on the emulator with a simulated broadcast, and with a real PC and phone in Step 9.
8. ✅ (2026-12-27) **The guide, privacy and a review:** Screen time, Daily brief, Pair your phone, Privacy, Troubleshooting, *Updating to v0.10.1* (the hub first: a new synced table), screen-reader names, pictures. The review found three things, all fixed: Edge writes *GitHub and 3 more pages* in a title when a window has more tabs, which hid the site; and task and chore notifications showed names with the app lock on, against [its spec](app-lock.md). And pairing during the phone's setup opened setup a second time, from its first page (since v0.6.0).
9. ✅ (2026-12-27) **Test build and release** (version 0.10.1; test build 1 is Release run 52140254947, tried on the PC and the phone: Bluetooth, a goal and its notification, a reminder with the app lock on, linking a browser). It showed that an archived project had no way back: the PC now has **Undo** after **Archive**, and an **Archived** list with **Restore**.

**v0.10.2** (and, added 2026-12-28, a small PR first: **Undo** and **Restore** for archived categories, as projects got in v0.10.1)
1. ✅ (2026-12-29) **ADR-0043, the purge on the hub:** the worker (`purge-screen-time.ts`), what the pull reports (`purgedBefore`, `purgedThrough`), the Devices list's line; property tests with several devices.
2. ✅ (2026-12-29) **The purge on devices** (`packages/db/src/client/purge.ts`): clearing their own markers, Standalone, and a removed device that pairs again.
3. ✅ (2026-12-29) **Folding:** the `screen_days` table, folding five days a minute until none is left and then once a day (`fold.ts` in core, `screen-time-fold.ts` in db), every reader of old days, the card's line; property tests that nothing the app says changes, and with several devices.
4. ✅ (2026-12-29) **The guide, a review, test build and release** (version 0.10.2; test build 1 is Release run 52498762824, tried on the PC and the phone). Measured on made-up data (a hub, a PC and a phone, 200 days of screen time, 2026-12-29): folding the 107 old days took about a second on each device, at most 50 ms at a time; after the purge, 22,214 hourly rows were 10,093 and 1,526 days, with the same totals, late time and trends.

## Not in these releases

Weekday or weekly goals; blocking an app; a warning before a limit is passed; goals for late screen time or for a website; goals in the brief, the weekly review, Ask or trends; one-tap logging of time outside focus blocks; pairing by holding the phone near the PC; purging other deleted rows.
