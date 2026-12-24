# Screen time (v0.8.0)

> **Status: released in v0.8.0; planned 2026-12-12** ([roadmap v0.8.0](../roadmap.md#v080--screen-time)). The decisions ([R31](../open-questions.md#resolved)) were made one at a time on 2026-12-11 and 2026-12-12, from the author's own outline, which was checked against the code and corrected (see [What changed from the first outline](#what-changed-from-the-first-outline)). Each day below is its own branch and pull request.

## Why

Avchetan knows what you write down, but not where your day at the PC went. Writing "worked on the API for 2 hours" is exactly the kind of friction Avchetan exists to remove, and people forget most of the hours they don't write about. The PC can see which app is in front. It can add that up quietly, without filling your entries, and it can hand the brief, the weekly review, Ask and trends honest numbers: *5 h on screen, 2 h 10 m on Engineering, 2 focus blocks, 40 min after 11 pm*.

It must stay what Avchetan is: **local-first, private, and free of model calls for every window switch.** Nothing here sends an entry to a model, keeps a window title, or records anything until you turn it on.

## What's in it

| Day | Item | Where |
|---|---|---|
| 1 | Clean-up first: `queries.ts` split by subject, both apps share query functions and keys, `SETTINGS_TABS` into services, creating a project returns its ID, small fixes in code this release touches | db + both apps |
| 2 | ADR-0038 and the [data model](#5-data-model): `screen_buckets`, `focus_blocks`, `screen_ignored_apps` in both dialects, repositories, export and backup | db + server |
| 3 | [The PC's collector](#2-on-the-pc-what-is-recorded-and-when) in Rust: foreground changes, idle, lock and sleep, a buffer in memory | PC (Rust) |
| 4 | [Turning sessions into hours and focus blocks](#3-hours-projects-and-focus-blocks) (pure TypeScript, tested hard) | `packages/core` |
| 5 | Recording on the PC: the timed write, [Settings → Screen time](#1-turning-it-on), the tray, the offer after updating | PC |
| 6 | [The Screen time card](#4-the-screen-time-card) on the PC's Days: totals, projects and apps, focus blocks, **Log as activity**, **Ignore app**, **Assign to project**, **Delete this day's screen time** | PC |
| 7 | The same card on the phone; **Delete screen time…** in Settings; the Days page fixes | Phone + PC |
| 8 | [The brief, the weekly review and Ask](#6-in-the-brief-the-weekly-review-and-ask) | core + both apps |
| 9 | [Trends, the late-night pattern and rule suggestions](#7-trends-patterns-and-rule-suggestions) | core + both apps |
| 10 | [The phone's time-zone setting](#8-the-phones-time-zone-setting-q30) (Q30) | Phone |
| 11 | Quality day: test hygiene and the small code-review items ([Later](../roadmap.md#later--unscheduled)) | All |
| 12 | Accessibility, the user guide read through, a privacy and security review of the release | All |
| 13 | Test build and release | All |

**Later, in v0.10.0:** the phone records its own screen time (Android's usage access), and the phone finds the PC over Bluetooth on a button press. Both are phone-side native work, so they ship together ([roadmap](../roadmap.md#v0100--the-phones-screen-time-and-find-my-pc)).

## 1. Turning it on

**Decided (2026-12-11):**
- **Off by default** on every device. After updating to v0.8.0, the PC offers it once (*Avchetan can count how long you spend in each app. Turn on?*), with **Not now** as the safe choice: a card at the top of **Days** until either is chosen (`screen.offered`). Otherwise it is in **Settings → Screen time**, a tab of its own.
- **When it records:** **Always**, or **Only these hours** (days of the week, a start and an end, for example Monday–Friday 9:00–19:00).
- **Idle:** after **3 minutes** without keyboard or mouse input (1, 3, 5 or 10), you count as away until you are back. **Apps that count while you watch:** a short editable list (it starts with Zoom, Microsoft Teams, VLC and Media Player) keeps counting without input while it is in front, so a call or a video isn't cut off at 3 minutes. A browser can't be told apart by what it shows, so a call in a browser tab counts as idle; the guide says to raise the cutoff for that.
- **Focus block length:** 25 minutes by default, editable.
- **Save every:** **15 minutes** by default, any whole number from 1 to 60 (decided 2026-12-18, the user's first outline; the plan of 2026-12-12 had fixed it at 5). It also saves on lock, sleep, pause, quit and at midnight.
- **Pausing:** the tray's existing pause becomes **Pause window context and screen time for 1 hour**, one pause for both, kept across restarts as today.
- **The deny-list is shared with window context:** an app on it is never recorded, not even its name.
- **Forget the last hour** in the tray drops what is still in memory and the last hour's buckets and focus blocks: this PC's buckets for every local hour the last 60 minutes touch (so up to two hours of buckets), and its focus blocks that ended in that hour.
- **Quitting** from the tray asks the dock to save and waits 1.5 seconds before closing.
- **Settings stay on the PC** in v0.8.0. They are device settings (`defineSetting`), not synced, except the [ignored apps](#4-the-screen-time-card), which are synced so the phone can ignore an app too.

There are no screen-time settings on the phone until v0.10.0.

## 2. On the PC: what is recorded, and when

**Rust only collects; TypeScript decides.** The Rust side (`src-tauri/src/screen_time/`, new) knows which window is in front; everything that turns that into data (the deny-list, the ignore list, rules, projects, hours, focus blocks) is TypeScript in `packages/core`, tested with Vitest, as window context already does.

- **Foreground changes** come from a Windows event hook (`SetWinEventHook` for `EVENT_SYSTEM_FOREGROUND`, out of context, on its own thread with a message loop), so there is no polling. It reuses `context.rs`'s reading of the window: the program's file name, its description and its title.
- **Idle:** a check every 5 seconds of `GetLastInputInfo`. When idle passes the cutoff, the session ends at the last input, not at the moment it was noticed. Apps on the *count while you watch* list are exempt while they are in front.
- **Lock and sleep end counting.** Locking the PC (`WTSRegisterSessionNotification`), sleep and shutdown end the current session at once; it starts again on unlock or wake. While the PC is locked, Windows' lock screen is in front, and it never counts.
- **Never recorded:** Avchetan's own windows, the desktop and the taskbar (as window context skips them). A window run as administrator, whose program Windows won't tell, counts as **Unknown app** (`(unknown)`).
- **A new title in the same app** (another browser tab, another file) is noticed at the next 5-second check and starts a new session marked as continuing, so rules can match it without counting another visit. (Built on Day 3, 2026-12-18.)
- **The buffer lives in memory only:** a list of finished sessions (start, end, program, title, input-active or watching) plus the current one. Titles never reach the disk: TypeScript uses them to match [rules](window-context.md#rules) and then drops them.
- **At the *Save every* interval** (15 minutes by default), and on lock, sleep, pause, quit and at midnight, the webview takes the finished sessions (`screen_take_sessions`) and records them in **one transaction through the repository layer** (non-negotiable rule 2). Taking them empties the buffer only after the write succeeded (`screen_ack_sessions`), so a failed write loses nothing.
- **A crash or a forced quit loses at most the time since the last save** (one interval). Nothing is ever counted twice (see [§5](#5-data-model)).
- **The schedule and the pause** are checked in Rust, so nothing outside the hours is even held in memory. The dock sends the hours as UTC ranges for the next days, worked out in the app's time zone, and again at each midnight and settings change, so Rust needs no time zones. A session is cut at the end of the hours, not up to 5 seconds later.
- **Taking and acknowledging** (built on Day 3): `screen_take_sessions` cuts the current session at that moment (the rest goes on as a continuation, so a long stretch in one app is saved too) and returns every session not yet acknowledged with a number; `screen_ack_sessions(upTo)` forgets them once written. A failed write takes them again next time. At most 20,000 sessions are held (about two weeks); past that the oldest go and the next take says how many. Lock and sleep ask the dock to save (`screen:save`).
- **Logs** say how many sessions and buckets were written and how long it took. They never name an app, a title or a project (non-negotiable rule 11).
- **Battery and CPU:** an event hook and a 5-second idle check. The test build measures the PC's CPU and memory with it on for a working day.

## 3. Hours, projects and focus blocks

`packages/core/src/screen-time/` (new, pure, tested):

1. **Filter:** drop apps on the deny-list and the ignored list. Keep the program's file name and its description; the title is used only in step 2.
2. **Match rules** with the existing `matchRules` ([window context](window-context.md#rules)): the most specific rule with a project gives the project ([§1 of telling projects apart](screen-time-projects.md#1-the-most-specific-match-wins-decided-2026-12-24), from v0.8.1); all matching rules give their tags. Then the title is dropped.
3. **Split into hours** of the local day, in the time zone the PC uses (its setting, or Windows'). A session from 10:50 to 11:20 adds 10 minutes to 10:00 and 20 to 11:00; one across midnight goes to both dates. In a daylight-saving change, the repeated hour is one bucket (it can hold up to 2 hours), and the spec of the card says so.
4. **Very short visits** (under 15 seconds) **still count in the total.** They don't count as a switch and don't start a focus block. (The first outline dropped them, which made the day's total too low.)
5. **Focus blocks** (decided 2026-12-12): a stretch with one **project**, or one **app** when no rule gives a project, of at least 25 minutes. Visits of **up to 2 minutes** to other apps don't end it, and don't count toward it. Idle or a lock longer than the cutoff ends it. A block may cross hours and midnight; it belongs to the date it started.

**Built on Day 4 (2026-12-18)** as `prepareSessions`, `bucketsFrom` and `findFocusBlocks` in `packages/core/src/screen-time/`, with property tests (hours in seven zones with daylight saving and half-hour offsets; a day fed in one write or several gives the same focus blocks; every stretch of 25 minutes on one project or app is inside a block of it). Details settled while building it:
- A browser's title is matched against rules too: it is never kept, so the browser-titles setting, which is about keeping, doesn't apply.
- Hours are found by the local minute, so zones with half-hour offsets (India) are cut right.
- A visit is counted in the hour it started. A save can cut a visit; the next write sees only its own part, so a visit cut within its first 15 seconds isn't counted, and `max_streak_sec` is the longest within one write (the bucket keeps the larger).
- A focus block's break is the clock time since its project or app was last in front (gaps included). Nothing recorded for longer than the idle cutoff ends it. When a break ends a block, the visits on break are looked at again as the start of the next block, so a switch from one project to another for 40 minutes makes two blocks, back to back.
- The search carries its state from one write to the next in memory; after a restart a block still going starts again.

**Late at night:** screen time between midnight and 4:00 belongs to **the night before**. *Late screen time* is time after 23:00 on a day plus the time before 4:00 the next morning. The first outline put the after-midnight part on the wrong day, which would have shifted every "late night → next day" pattern by a day.

## 4. The Screen time card

On **Days**, on the PC and on the phone (decided 2026-12-11; the phone shows the PC's time, synced), a collapsed card under the day's entries:

```
┌ Screen time · 5 h 10 m ───────────────────────────────── ⌄ ┐
│ Engineering   ████████████████░░░░  2 h 10 m               │
│ Design        ██████░░░░░░░░░░░░░░  48 m                   │
│ No project    ███████████░░░░░░░░░  1 h 32 m  (Figma, Edge…)│
│ Focus: 10:05–11:40 Engineering 1 h 35 m   [Log as activity] │
│        14:10–14:45 Design 35 m            [Logged ✓]       │
│ Late: 40 m after 23:00                                      │
│ [Delete this day's screen time]                             │
└─────────────────────────────────────────────────────────────┘
```

- **By project first**, then **No project** with its apps; tapping a project or *No project* lists its apps and minutes.
- **Log as activity** on a focus block makes a normal activity (the project, `duration_min`, the block's times in its title, in the **work** category or the project's usual one) with **no model call**. The block remembers its activity, so it can't be logged twice; deleting the activity offers to log it again.
- **Ignore app** (from an app's line): asks first, then the app is added to the **ignored apps** (synced, decided 2026-12-12), the PC stops recording it, and its past time is deleted on every device.
- **Assign to project** (from an app under *No project*): makes an app-only [rule](window-context.md#rules) for it, then offers: *Also give the last 7 days of Figma (3 h 20 m) to Design?* (decided 2026-12-12). **Yes** moves only time that has no project yet, never the current hour (see [§5](#5-data-model)). A rule with a title part applies from now only, because titles are never kept.
- **Delete this day's screen time** asks first. **Settings → Screen time → Delete screen time…** deletes a range or everything. Deleting is a soft delete that syncs, so every device forgets it (decided 2026-12-12).
- No card when the day has no screen time; *Screen time is off* with **Turn on** only on the PC, and only on today.

**Built on Day 6 (2026-12-18), details the outline left open:** the card sits under the chores, on today and past days only, collapsed. Its total is the calendar day's; **Late** is that day's night, 23:00 to 04:00 the next morning (so the next day's total also holds its early hours). Times read *1 h 40 min*, like the rest of Days. **Log as activity** titles the activity *Focused on Engineering, 10:05–11:40* (the app's name when the block has no project) and `duration_min` is the block's active minutes; logging a block whose activity is still there returns that activity. **Ignore app** also deletes the focus blocks named after the app that have no project; blocks that follow a project stay, because they hold other apps' time too. **Assign to project** lists active projects; when the last 7 days hold under a minute of that app with no project, it says *From now on, Figma counts for Design* and asks nothing. *Screen time is off* shows only after the offer on Days was answered, so the two never show together. Writes go through the dock (`screen.logFocusBlock`, `screen.ignoreApp`, `screen.assignApp`, `screen.moveRecent`, `screen.deleteDay` in `packages/core/src/writes/actions.ts`), so the phone can reuse them on Day 7.

**Built on Day 7 (2026-12-18):** the phone shows the same card (tap an app for **Assign to project** and **Ignore app**; no *Screen time is off* line, since the phone records nothing yet). It reads times and *the current hour* in the phone's own zone until Day 10 adds the setting. **Settings → Screen time** on the PC lists the **Ignored apps** with **Take off**, and has **Delete screen time…** (*These days* or *Everything*); both work with recording off, through `screen.unignoreApp` and `screen.deleteRange`.

## 5. Data model

Three new **synced** tables (decided 2026-12-11: screen time syncs like everything else), in both dialects with a migration each and the schema parity test (non-negotiable rule 10). Only compact totals travel: no raw sessions, **no titles** (decided 2026-12-11).

**`screen_buckets`**: one device's time in one app, for one project, in one hour.

| Column | Notes |
|---|---|
| `id` | `derivedId('screen_bucket', deviceId, loggedDate, hour, app in lower case, projectId ?? 'none')` |
| `device_id` | The recording device's ID |
| `logged_date`, `hour` | Local date `YYYY-MM-DD` and hour 0–23 |
| `app`, `app_name` | `Code.exe` and *Visual Studio Code* (Unknown app when Windows won't say) |
| `project_id`, `tag_paths` | From rules at the time it was recorded |
| `active_sec`, `switch_count` | Seconds in front (input or watching), and visits of 15 s or more |
| `max_streak_sec` | The longest unbroken visit inside the hour (decided 2026-12-18: kept **as well as** focus blocks, the user's first outline); a write keeps the larger value |
| sync columns | `created_at`, `updated_at`, `updated_by_device`, `deleted_at` |

**`focus_blocks`**: `id` = `derivedId('focus_block', deviceId, startedAt)`; `device_id`, `logged_date` (the start's date), `started_at`, `ended_at`, `active_sec`, `project_id`, `app` (the main app when there is no project), `activity_id` (set by **Log as activity**).

**`screen_ignored_apps`**: `id` = `derivedId('screen_ignored_app', app in lower case)`; `app`, `app_name`. Removing an app from the list soft-deletes its row.

**Writing** (decided in the review of 2026-12-12):
- **A write adds, it never replaces:** `active_sec = active_sec + n` and `switch_count = switch_count + m` (and `max_streak_sec` keeps the larger), in the same transaction as the outbox entry. Writing totals instead would let a restart, which starts with an empty buffer, overwrite the earlier part of the hour with a smaller number.
- **Adding to a deleted bucket starts it again** at `n` and clears `deleted_at`, so deleted time never comes back.
- **Only the recording device writes its own buckets' time.** Other devices change a bucket only to delete it, or to move a **finished** hour's time to a project (*Assign to project*). Moving adds the seconds to the target bucket and soft-deletes the source, so a sync never meets two devices changing the same row's time. The current hour is never moved, because the PC is still adding to it.
- **Size:** about 50–150 buckets and 0–6 focus blocks a day on a PC in daily use (the first outline guessed 20–40), so a year is about 50,000 small rows. The phone pulls them like other rows.
- **Export** includes the three tables; **backups** include them, as everything else in the database.
- The hub's [server device](../decisions/0021-server-organizes-as-a-device.md) has the same tables in its copy, so the hub's brief and Ask see screen time too.

## 6. In the brief, the weekly review and Ask

**What a model may see** (decided 2026-12-11): **totals, projects and focus blocks go to any model** you use; **app names go only to a model on your PC** (Ollama), as private entries do today. With a cloud model, the facts read *5 h 10 m on screen; Engineering 2 h 10 m; 2 focus blocks (longest 1 h 35 m, Engineering); 40 min late* and never name an app.

- **Daily brief:** the day's totals and focus blocks among its facts (with v0.7.0's *You wrote* / *It looks like*, screen time is a fact code worked out, not something you wrote, so the brief labels it *On screen*).
- **Weekly review:** the week's screen time by project, focus blocks, and late screen time per night.
- **Ask:** screen-time questions are **answered by code, without a model**, like the totals v0.5.0 added (`question-facts.ts`): *How much screen time did I have today / yesterday / this week?*, *How long was I in VS Code this week?*, *How long on Engineering last week?*. Other questions get the period's screen totals among the facts v0.7.0 gathers.

**Built on Day 8 (2026-12-18)** (`packages/core/src/screen-time/facts.ts`): one `screenTotals` for a period (every device; nights 23:00–04:00 counted to the evening's day) feeds three places. **Brief:** prompt `daily-brief.v5` gets the day's line (*5 h 10 min on screen; Engineering 2 h 10 min, No project 3 h; 2 focus blocks (longest 1 h 35 min); 40 min after 23:00*, with apps for a local model) and may use it only in the observation; the saved brief gains a code-written `On screen:` line, never with apps since it syncs, shown under its own **On screen** heading on both apps. **Weekly review:** one candidate pattern, `screen-week`, by project, focus blocks and each late night, always kept among the candidates when the week has screen time (the model words it like the others, and a number it invents falls back to the app's sentence); the card's first line adds *12 h 30 min on screen*. **Ask:** a question with a period that asks only a screen number (the total, an app by its shown name, or a project, with *how long* and no other topic such as *work*) is answered by code; otherwise the period's totals arrive as a `screen_time` lookup already made, and the model can call the new `screen_time` tool, which gives app names only to a local model.

## 7. Trends, patterns and rule suggestions

- **Trends:** **Screen time** and **Late screen time** as lines (per day, week or month), and a project's screen time beside its logged time.
- **Patterns** (`patterns.ts`): `DayFact` gains `screen_min`, `focus_blocks` and `late_screen_min` (the night *before* the morning it is compared with), so a pattern like *4 of 5 nights with more than 45 minutes on screen after 23:00 were followed by low energy* can be found, with the usual minimum counts.
- **Rule suggestions:** an app with **more than 2 hours in 7 days and no project** gets one dismissible suggestion, on the card and in **Settings → Screen time**: *You spent 3 h 20 m in Figma this week. Link it to a project?* **Link** opens *Assign to project*; **Not this app** hides it for good (a device setting).

**Built on Day 9 (2026-12-18):** the trend keys are `screen_time_pc_min` and `late_screen_time_pc_min` (`packages/core/src/screen-time/daily.ts`), listed only when no category or tag is picked, and drawn as bars like every other number (the plan said lines). Their bars have no activities, so a click opens the day. In trends, late time counts for the evening, as on the card; in patterns, for the morning after (`screenDayFacts`: `screenMin`, `lateMin` from the night before, `focusBlocks`). The patterns are `screen:late>=45`, `screen:total>=360` and `screen:focus>=2`, compared only with days that have screen time (`DaySet.applies`). A project's screen time is a line on its page (*screen time: 6 h this month · 40 h in all*), not a second line in Trends. Suggestions (`screen-time/suggestions.ts`) say *in the last 7 days* rather than *this week*, because they count 7 days back from today. They are left out once an app-only rule gives the app a project. **Not this app** is the shared write `screen.hideSuggestion` into the device setting `screen.suggestions_hidden`. The phone's card shows the first suggestion too.

## 8. The phone's time-zone setting (Q30)

**Decided (2026-12-12):** the phone gets **Settings → General → Time zone**, default **Use the phone's**, the same setting the PC has (`general.timezone`). It is per device and not synced. The phone's brief, Ask's *today* and its day grouping use it. Screen time keeps the date it was recorded on, so a phone set to another time zone shows the PC's day as the PC counted it.

**Built on Day 10 (2026-12-18):** the setting moved from the desktop into `packages/core/src/device/time-zone.ts`, so both apps read and write the same `general.timezone`. The phone keeps its choice in memory (`apps/mobile/src/services/time-zone.ts`, read when the store opens and after a change), and everything that counted days in Android's zone uses it: capture, Days and *today*, Ask, the brief and its reminder, chores, tasks, search, export names and the zone sent to the hub. The screen is **More → General → Time zone** (the phone's More has no Settings page): a list to search by city, or a full zone name typed in, and **Use the phone's**. The list always includes about 50 common zones, because Android's engine may not list zones, and Node and Chromium list some only by old names (*Asia/Calcutta*). A change refreshes every screen, sets the reminders again and syncs, so the hub has the new zone.

## Privacy, in short

- Off until you turn it on; one pause for window context and screen time; **Forget the last hour**; delete a day, a range or everything.
- Never kept: window titles, raw switches, anything from apps on the deny-list or the ignored list, anything outside your hours.
- Synced and backed up like your entries: per-hour totals per app and project, and focus blocks. Encrypted on the way to the hub ([ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md)) and in backups ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)).
- App names reach only a model on your PC; totals and projects may reach the model you chose.
- [Privacy](../user-guide/privacy.md) gets a *Screen time* section, and a new guide page, *Screen time*, explains all of it.
- Deleted screen time is blanked: the row that syncs the deletion keeps no app and no seconds (added in the Day 12 review, [ADR-0038](../decisions/0038-screen-time-hourly-buckets.md#added-on-day-12-2026-12-19-from-the-privacy-review)).

## What changed from the first outline

The author's first outline (kept outside the repository) was checked against the code on 2026-12-11 and in a second review on 2026-12-12. What was corrected:
- The app deny-list is window context's (`filterContext`, `context.deny_list`); `allow_list.rs` is v0.6.0's list of network addresses.
- Settings use `defineSetting` in `packages/db`, not a settings module in core; rule matching is TypeScript (`matchRules`), so Rust only collects.
- Screen time syncs like everything else instead of an opt-in switch, which would have kept it from the hub's brief and Ask and needed the history queued when switched on.
- Focus blocks are their own rows: the longest streak inside one hour can't show a block that crosses an hour.
- Writes add instead of replacing; lock and sleep end counting; time after midnight belongs to the night before; very short visits count in the total; the recording device's ID, not *desktop* or *mobile*; no setting for the write interval; a realistic row count.
- Added: apps that count while you watch, the synced ignore list, focus blocks that follow a project with 2-minute breaks, applying a new rule to the last 7 days, deleting screen time, and what a model may see.
- Left for later: the alert for rapid switching between apps; the phone's own screen time (v0.10.0).

## Not in v0.8.0

Telling projects apart (the most specific rule wins, recognition words, a project name per hour, apps that follow your project): [v0.8.1](screen-time-projects.md). The phone's own screen time and finding the PC over Bluetooth ([v0.10.0](../roadmap.md#v0100--the-phones-screen-time-and-find-my-pc)); an alert for rapid app switching; screen-time goals or limits; browser page addresses; screen time on Linux or macOS (the PC app is Windows only).
