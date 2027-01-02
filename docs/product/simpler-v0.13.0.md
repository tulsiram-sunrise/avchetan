# Simpler (v0.13.0)

> **Status: planned in detail 2027-01-02** ([R53](../open-questions.md#resolved), [R54](../open-questions.md#resolved)). Being built: steps 1 and 2 are done. The reasons are in the review [a simpler Avchetan](simpler-avchetan.md). The menus were approved from a clickable drawing on 2027-01-02.

The same app with less to see, name and choose between. No feature is removed and no data changes: this release moves, groups and renames.

**Limits that hold for every step**

- **No synced table or value changes,** so a device on v0.12 keeps syncing with one on v0.13. Stored names stay as they are (`assumed`, `cancelled`, the page ids); only the words on screen change.
- **Old words keep working** in search, `/open` and the short commands: *chore*, *trends*, *review*, *layout*.
- **Everything works with no model and offline,** as now.

## 1. Menus

| Item | Tabs inside | Was |
|---|---|---|
| **Today** | | Today |
| **Plan** | Tasks · Routines, with *Plan my day* above both | Tasks, Routines |
| **Ask** | | On the PC only `?` in the capture box |
| **Insights** | This week · Numbers · Screen time | The Sunday card, Trends, Screen time |
| **Library** | People · Projects · Tags · Categories | The same pages |

- **Settings** stays at the bottom. **Search** stays the box at the top (the icon on the phone).
- **An item opens the tab last used in it,** or its first.
- **The PC's four layouts stay.** All show the five items, and the tabs at the top of the page. The grouped sidebar also lists the tabs of the open item, and only that one.
- **The phone has one bar in every theme:** Today · Plan · **+** · Ask · More. The **Tabs** choice in Appearance goes, and a saved one is ignored. Insights, Library and Settings are in **More**.
- **Ask on the PC** is the capture box's Ask with more room: the same code, the same sources under the answer. Questions and answers are kept on this device only, as now (`ask_history`, never synced); the page doesn't list old ones.
- **This week** shows the newest [weekly review](weekly-review.md), with arrows to earlier ones. The card on a Sunday stays.

## 2. Needs you

One page for what waits for the user, in place of **Review**. Today shows one line, *3 things need you*, and no line when there is nothing. The page isn't in the menu; `/open needs you` and search find it.

| What waits | Its button |
|---|---|
| An entry that couldn't be organized | **Try again** |
| *Changed on two devices* | The choices its notice has now |
| A category the AI made | **Keep**, or merge |
| An app or website that could go to a project | **Link**, or *Not now* |
| A sync, backup or hub problem | What its notice offers now, with its guide link |
| The app lock offer, once (§6) | **Turn on**, or *Not now* |

- It gathers only what the apps already find. New kinds of finding come later ([review, §5](simpler-avchetan.md#5-beyond-what-you-asked-for)).
- **Problems come first,** then the newest.
- **What puts data at risk keeps its own notice on Today:** a recovery key not saved or not entered, and a hub that refuses this device.
- Entries still waiting for a model aren't listed: nothing is asked of the user.
- The list is made by one function in `packages/core` from what each app passes in, so both apps agree.

## 3. Today

On today: **Needs you** (when there is something) → **To do** → **Entries** → **Your day**. On a past day: **Your day** first and open, then what was done, then entries. On a day ahead: To do only.

**To do** is one list of plan items, due tasks and routines to tick off:

1. Overdue tasks, oldest first. More than three fold into one line, *▸ 7 overdue*, as now.
2. What has a time, in time order. The one on now is marked.
3. What has no time.
4. What is done, folded into *▸ 4 done*.

- Each thing is listed once: a task in the plan is one row with its time.
- **Plan my day**, or **Change the plan**, **Replan from now** and the rest of the plan's menu, stand at the top of the list.
- Ticking a row does what its kind does now: the task, the plan item or the routine.

**Your day** is one card with the daily brief, screen time and the time not logged (day coverage; its switch stays). It is closed until the brief's time (21:00 unless changed), then open. Opening or closing it by hand holds for that day.

## 4. Names

| Now | New |
|---|---|
| *Chore* | **Routine** |
| *Tick it off* / *Assumed* | The question **Do you want to tick this off each day?** Yes / No |
| *Cancel task*, *Cancelled* | **Won't do** |
| *Your week* | **This week** |
| *Trends* | **Numbers** |
| *Review* | **Needs you** |
| *What Avchetan learned*, *Commands*, *Taught*, window rules, recognition words | One page, **What Avchetan knows**: *Your fixes* · *Your commands and shortcuts* · *How projects are recognised* |

The daily brief's prompt says *chore*. If the word can reach the brief's text, the prompt gets a new version and its fixtures run again.

## 5. Settings

| Tab | Holds | Under **Advanced** |
|---|---|---|
| **General** | Appearance, daily brief, reminders, time zone, start with Windows, About (with *What you use*) | |
| **Capture** | The shortcut, which key saves, voice | See-through box, window context, clipboard snap |
| **AI** | Who organizes and answers, *What Avchetan knows* | New categories, AI usage |
| **Screen time** | The switch, goals, ignored apps | Idle time, how often it saves, how long an app follows a project, browser suggestions, devices |
| **Privacy & data** | App lock, private tags, recovery key, backups, export | Restore and old hub data |
| **Devices** | Home Hub, sync, pairing, paired devices, Setup check | The hub's port, its log, the detailed log |

- **Advanced** is closed each time Settings opens, except when search or `/open` leads to something in it: then it is open there.
- The phone's **More** lists the same six groups, without what only the PC has.
- The tab ids change, so every place that opens one is checked: `/settings <tab>`, error fixes (`ERROR_HELP`), notices, and the guide. Old tab names lead to the new tab.

## 6. Setup

For new installs only.

1. **How will you use it?** *Just this PC*, *Home Hub on this PC*, *Connect to my hub or server*. On the phone: *Connect*, *Just this phone*, *Skip*.
2. **What that needs, and nothing else.** *Just this PC* uses Ollama when it is found, and says so; else the user chooses a model or *Skip for now*. *Home Hub* chooses models, turns the hub on and pairs a phone. *Connect* takes the code.

- **The rest has a default:** the Classic theme; the app lock off; checking for new versions on, said in one line with the way to turn it off.
- **The app lock** is offered once in Needs you, three days after setup, where Windows Hello or a phone lock is set up.
- **Themes** get one line on Today in the first week, until it is closed.
- **The recovery key** is unchanged: full screen once on the PC, a notice on Today on the phone ([ADR-0036](../decisions/0036-recovery-key-age-identity.md)).

## 7. The capture box

- **`/` lists six commands:** done, find, plan, brief, undo, teach, then the user's own. The rest appear as soon as a letter fits.
- **Ask this instead (Tab):** shown under the box when a line is clearly a question. Enter still saves the entry. On the phone it is a button.
- The check is a function in `packages/core` with no model and no network: a question mark at the end, or a question word at the start with enough words after it, in English and Hindi. It is tested against made-up entries that only look like questions (*how to tie a bowline: watched a video*), and prefers to stay quiet.

## 8. The phone's dates and tasks

- **Android's own date and time pickers** wherever the phone has a typed date or time: tasks, reminders, routines and their rules, search, the daily brief. The library must be AGPL-compatible and work with the app's Expo version.
- **The task screen** starts with the title and **Done · Tomorrow · Pick a date**. Under **More**: note, partly done, reminder, repeat, person, won't do, delete.
- **The PC's More menu** on a task has the same groups in the same order.

## 9. What you use

**Settings → General → About → What you use**, on both apps: counts of the last 30 days **on this device**.

- **Counted from rows that exist:** entries by way of writing (typed, voice, widget, shared), plans, routines ticked, goals, the user's own commands, questions asked (`ask_history`).
- **Counted by a small new daily counter:** pages opened, commands used. It holds a name from a fixed list, a day and a number; never words, titles or apps.
- The counter is a setting of this device: **not synced, not sent, not logged, not in exports**, kept for 90 days, with a switch and **Clear**.
- Nothing is hidden or removed because of it.
- **As built:** a command the user taught counts as *Your own commands*, without its name. A plan or a ticked routine keeps only the device that changed it last, so it counts there. Goals, own commands and own shortcuts are shown as how many there are now, on all devices. Coming back to the same page within a minute isn't opening it again. The counter is part of the database, so a **backup** of this device holds it; an export doesn't.

## Plan

One PR per step, merged before the next. Each visible step is tried in the demo copy, or on the emulator, first. The guide pages a step touches change in that step.

| Step | What |
|---|---|
| 1 | **What you use** and its counter on both apps, first so that it counts the whole release. ✅ 2027-01-02: table `usage_counts` (SQLite migration `0020`), `packages/core/src/usage/` |
| 2 | The PC's menus in all four layouts, with the tabs in the page. ✅ 2027-01-02: `main-window/frame/`. **Ask** joins the menu in step 3 with its page; Insights keeps Review and Trends until steps 3, 5 and 8 |
| 3 | The PC's Ask page and This week |
| 4 | The phone's one bar, and More in the new groups |
| 5 | **Needs you**: the list in core, the page and the line on both apps |
| 6 | The To do list in core, and Today on the PC |
| 7 | Today on the phone |
| 8 | The names, and *What Avchetan knows* on both apps |
| 9 | The six Settings tabs and Advanced on both apps |
| 10 | The shorter setup on both apps |
| 11 | The `/` list and *Ask this instead* |
| 12 | The phone's pickers, and the task screen on both apps |
| 13 | The guide read through, new pictures, What's new, a review |
| 14 | Test build, release v0.13.0 |

Then about two weeks of use with no new features, before [v0.14.0](../roadmap.md#v0140--organizing-accuracy).

## Done when

- Every page and setting of v0.12 can be reached from the new menus and by its old name (a test over the old list).
- Today lists no task, plan item or routine twice, on both apps (a test with many made-up days).
- Needs you is empty, and its line gone, on a device with nothing waiting.
- A device on v0.12 and one on v0.13 sync both ways with nothing lost.
- A new PC with Ollama running gets from the first window to a saved entry in two choices.
- The phone has no typed date or time left.
- What you use makes no network request and adds nothing to the outbox (a test).
- The guide, its pictures and the in-app help use only the new names.

## Not in this version

Notices of new kinds, the phone's calendar and closing the day ([after v0.14.0](../roadmap.md#after-v0140)); hiding an activity that repeats its entry, and buttons shown only on hover (proposals in [the review](simpler-avchetan.md#calmer-screens)); removing any feature.
