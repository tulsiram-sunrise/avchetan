# A simpler Avchetan: review and plan

> **Status: for discussion.** Written 2027-01-01 from the docs, the roadmap, the code of both apps and the screenshots, then checked by running both apps the same night ([what happened](#what-happened-when-the-apps-were-run)). The faults it found are [fixed](#what-was-fixed); nothing else here is decided or scheduled. Decisions go to [open questions](../open-questions.md), ADRs and the [roadmap](../roadmap.md) as usual. No usage data exists, so *what to hide or remove* is judgement until [the usage count](#step-0-find-out-what-is-used) confirms it.

## In short

**The feeling that the app has become messy is right, but the mess is on the surface, not underneath.** The code has clear package boundaries, checked rules and tests. What grew is the number of things a person sees, names and has to choose between.

The cause is pace. There were 16 releases in eight weeks, and nine of them (v0.8.0 to v0.11.1) in the nine days to 1 January. Each feature was planned well on its own. None had time to be used before the next arrived, and nothing was ever taken away.

The six things to do, in order:

1. **Fix two checks that spoil correct answers.** *Fixed.* One moves things you did today to last week ([below](#two-checks-that-spoil-correct-answers)).
2. **Make deleting safe and visible.** *Fixed.* *Delete entry* looked like every other button and deleted at once, with no undo, on both apps ([§2](#2-buttons-and-screens)).
3. **Show less.** Ten pages become five, ten Settings tabs become six, and Today shows what to do first ([§1](#1-reshape)).
4. **Give each thing one name and one place** ([§1](#one-name-for-each-thing)).
5. **Make organizing more accurate before adding features.** Everything else is built on it ([§3](#3-the-big-picture)).
6. **Then add a few things that notice and act for you** ([§4](#4-features-worth-adding), [§5](#5-beyond-what-you-asked-for)).

## What was found

| | Today |
|---|---|
| Pages in the PC's menu (Classic) | 10, plus Settings |
| Settings tabs on the PC | 10 |
| Built-in `/` commands | 16, plus taught and learned ones |
| Looks | 6 themes × 4 layouts × light and dark, plus own colours and density |
| Places where you teach Avchetan something | 6 |
| Blocks that can appear on Today above your entries | 8 on the PC, and more on the phone with its banners |
| User guide | about 52,000 words |

**Two bugs found by reading, then seen in the running apps** (Ask in Calm and Bento; deleting an entry on both apps, and an activity on the PC):

- **Ask can't be reached on the phone in Calm, Mica, Journal and Bento.** Their tab bars have no Ask tab ([`tab-bars.ts`](../../avchetan-code/apps/mobile/src/navigation/tab-bars.ts)), More doesn't list it, and the phone's capture box doesn't take `?`.
- **Deleting an entry or an activity has no undo**, although tasks and routines have one.

## What happened when the apps were run

Both apps were run on 2027-01-01 with made-up entries: the PC app from today's code with its own hub and `granite4.2:3b` on a PC without a graphics card, and the phone app on an emulator, paired with that hub.

### Two checks that spoil correct answers

Small models make mistakes, so the app checks their answers against your words. Two of those checks are themselves wrong. Both were reproduced by calling the code directly, so **a better model doesn't help**.

| You write (on Friday 1 January) | What happens | Cause |
|---|---|---|
| *Met Priya for lunch, promised to send her the slides **by Monday*** | The lunch is filed on **Monday 28 December**, and People says Priya was last seen then. The entry says *✓ Organized* and Review says nothing is wrong | [`checkDate`](../../avchetan-code/packages/core/src/extraction/date-check.ts): the lunch's own words name no day, so it uses the *Monday* from the other half of the sentence, even when the model correctly said today |
| *Team meeting went well, report is due **Wednesday*** | The meeting moves to last Wednesday | The same |
| *Free 10 to 6 tomorrow: write report 2h, gym 1h **at 5pm**, call the bank* | All three are planned at 17:00, on top of each other | [`groundReply`](../../avchetan-code/packages/core/src/planner/ground.ts): a time passes if its hour stands **anywhere** in the text, not beside that item |

The first matters most: one sentence with something done and something due is how people write, and the wrong day reaches trends, people and briefs without a sign. Entries already stored may have it too, so the fix should also find them: activities filed on an earlier weekday that the entry names only for a task.

### What worked well

- **Capture is instant:** 29 to 60 ms per entry, with the PC busy.
- **Planning without AI** placed the same three things perfectly, with a break between them.
- **Pairing and sync:** the phone had the PC's entries, tasks, chores and people within seconds.
- **Undo** for a task, a routine and a plan. Setup check, and the way out when the hub's port is taken, are clear too.

### What got in the way

| Where | What happened |
|---|---|
| **Delete entry, Delete activity** | Gone at once: no question, no Undo. An entry was tried on both apps, an activity on the PC |
| **Merge a tag** | Picking a name in the list merged it at once: no question, no Undo |
| **Red in the wrong place** | In *Your data*, a harmless notice (*will be encrypted the next time Avchetan starts*) is red, while every delete is grey |
| **First minutes on the phone** | Saving the very first entry opens a full page with the recovery key. Back on Today, the entry sits **below** a setup notice, the calendar, a brief notice, a reminder offer, *Plan my day* and a screen time offer |
| **First minutes on the PC** | Ollama was found, yet *Just this PC* starts on Groq and asks for a key. *Finish* is grey between two blue *Save* buttons |
| **Ask** | 35 seconds. It found the promise, but said *by Monday* without the date, and added *You keep promises to friends by following through*, from one promise not yet kept |
| **Plan my day** | Reading the words took 61 seconds. The PC page has three equal blue buttons (*Read it*, *Add*, *Save*). At 23:30 it opens on today, with free hours that are over |
| **A day with a plan** | Each planned task is listed twice, under *Plan* and again under *Due* |
| **What the AI dropped** | *Felt tired* wasn't kept as energy or mood, and the promise wasn't linked to Priya: her page says *No open promises*. *Buy milk tomorrow* keeps the word *tomorrow* in its title |
| **The hub** | Turned off and on again, it has forgotten which models you chose, and *Turn on* stays grey until you choose again |
| **Deleted entries leave tags** | The entry with `#food` was deleted; the tag stayed in Tags, Search and Trends with nothing in it |

### The automatic checks

| Check | Result |
|---|---|
| Lint, types, standards, size, complexity, errors, accessibility, licences, links | Pass |
| Tests of shared, db, core, sync, mobile and desktop | Pass |
| Server tests | 297 passed and **5 timed out** with the PC busy. The three files pass when run alone (10 tests, 101 s), so their time limits are too tight for a busy PC |
| Desktop screenshot tests | 14 of 14 pass |
| Desktop shell in Rust | Format and lint pass, 142 tests pass |

The tests miss both wrong checks. The date check is tested with something done and something due in one sentence, but only with *tomorrow*, which can't be a past day; a weekday can. The planner's check is tested with one item at a time.

**Not tried:** voice, app lock, notifications, widgets, paid or cloud AI, screen time over a real day, a database with years of entries, and a real phone.

### What was fixed

Fixed on 2027-01-01, for v0.12.0. The tables above describe the apps before.

- **The date check:** a weekday from another part of the entry, or a deadline (*by Monday*), no longer moves an activity. Entries it had moved are found and organized again, once on each device; what you edited stays.
- **The planner's time check:** a time counts only for the item it stands beside.
- **Deleting:** an entry and an activity have Undo on both apps. Merging, deleting a window rule, removing a key and disconnecting ask first. What deletes is red with a bin ([UI conventions](../conventions/ui.md)).
- **Ask** is under **More** on the phone, in every layout.
- **First minutes:** the phone asks you to save the recovery key from Today instead of opening it over your first entry, and the screen time offer is last. The PC suggests Ollama when it finds it, and *Finish* is the main button.
- **Plan my day** opens on tomorrow when today's free hours are over. *Save* is its only blue button on the PC. Today lists a planned task once.
- **The hub** keeps its chosen models when it is turned off and on. Tags nothing uses are left out of Search and Trends.
- **Server tests** have longer time limits.

**Not fixed:** how well the small model organizes and answers (*felt tired* dropped, promises not linked, *tomorrow* left in a title, Ask's advice and its speed), typed dates instead of a date picker on the phone, and tags nothing uses still listed on the Tags page.

## 1. Reshape

### Five places instead of ten

The groups exist already ([new look §2](new-look.md)). Classic ignores them and lists every page. Make the group the page, with tabs inside, in every theme.

| Place | Tabs inside | Comes from |
|---|---|---|
| **Today** | — | Today |
| **Plan** | Tasks · Routines | Tasks, Routines, Plan my day |
| **Ask** | — | The `?` mode. The PC's main window has no page for it today |
| **Insights** | This week · Numbers · Screen time | The Sunday card, Trends, Screen time |
| **Library** | People · Projects · Tags · Categories | The same four pages |

Settings stays at the bottom. The phone gets **one** tab bar: Today · Plan · **+** · Ask · More, with Insights and Library in More.

### Today: what to do first, then what happened

Today stacks the brief, week card, plan, day coverage, chores, screen time, tasks and entries, in that order. What is due comes after the screen time. Proposed:

1. **One line for anything that needs you**, such as *3 things need you*. It opens the [Inbox](#one-inbox-for-everything-that-needs-you) and replaces the separate banners.
2. **To do**: one list with the plan, due tasks and chores together, in time order, overdue on top. Each thing is listed once.
3. **Entries.**
4. **Your day**: one card, closed until the evening, with the brief, screen time and unlogged time. On past days it is open and comes first.

### One Inbox for everything that needs you

The **Review** page sounds like the weekly review and sits under Insights. It actually lists entries that couldn't be organized, and is usually empty. Turn it into an **Inbox** that gathers what is now spread over several screens:

- entries that weren't organized
- *Changed on two devices*
- new categories the AI made, and people who may be the same person
- apps or sites that could be linked to a project
- sync, backup and hub problems

Each item has one suggested answer. When the Inbox is empty, it isn't shown.

### One name for each thing

| Confusing today | Proposed |
|---|---|
| *Routine*, *chore*, *assumed*, *tick off*, *repeating task* | **Task**: something to finish, once or repeating. **Routine**: a regular part of your day. Drop *chore*. Instead of *Assumed* or *Tick it off*, ask *Do you want to tick this off each day?* |
| *Review*, *Your week*, *daily brief* | **Inbox**, **This week**, **Daily brief** |
| *Cancel task* beside *Cancel* | **Won't do** |
| *Commands*, *Taught*, *What Avchetan learned*, *window rules*, *Recognised by*, *apps that follow your project* | One page, **What Avchetan knows**, with three parts: *Your fixes*, *Your commands and shortcuts*, *How projects are recognised* |
| *Category*, *project* and *tag* look equal | **Project** is the one you choose. Category and tags are filled in for you and edited only when wrong |
| *Delete*, *Remove*, *Forget*, *Archive* used loosely | See [the words](#the-words) |

### Settings: ten tabs to six

| New tab | Takes in |
|---|---|
| **General** | Appearance, daily brief, reminders, time zone, start with Windows, About |
| **Capture** | Capture box, Voice |
| **AI** | AI models, What Avchetan knows |
| **Screen time** | Screen time and goals |
| **Privacy & data** | App lock, private tags, recovery key, backups, export |
| **Devices** | Hub, sync, paired devices, Setup check |

Each tab shows at most about five choices. The rest goes under **Advanced**, closed: the hub's port, idle time, how often screen time is saved, how long an app follows a project, the never-name list, AI usage and the detailed log.

### Fewer steps

| Today | Proposed |
|---|---|
| The first entry on the phone opens the recovery key page | Show it once there are entries worth protecting, such as after a week, as a line in the Inbox |
| Ollama is running, but setup offers Groq | Choose what was found on the PC, and say so |
| Setup asks for a look, a mode, models, the app lock, the update check and the recovery key | Ask only *Just this PC*, *PC and phone* or *Connect to my hub*. Use defaults for the rest and offer them after a few days |
| You must know `?` and `/` | Keep them, and when a typed line is clearly a question, show **Ask this instead (Tab)**. Enter still saves, so capture stays instant |
| `/` lists 16 commands | List the six most useful: done, find, plan, brief, undo, teach. The others still work when typed |
| On the phone you type dates as `2026-11-25` and times as `20:00` | Android's own date and time pickers |
| A task's editor on the phone is one long form | Done, Tomorrow and Pick a date at the top. Note, progress, reminder, repeat and person under **More** |

### Keep, merge, hide

| Verdict | Features |
|---|---|
| **Core: polish these** | Capture on both apps, organizing, Today, tasks and reminders, Ask, sync, backups, the daily brief |
| **Merge** | Chores into routines · the week card into Insights · taught and learned commands into one page · day coverage, unlogged time and the *On screen* line into one *Where the day went* part |
| **Hide under Advanced** | Window rules, clipboard snap, screen-time tuning, Find my PC over Bluetooth, own colours |
| **Freeze: fix bugs only** | Themes and layouts, taught commands, screen time, other ways to run the server |
| **Consider removing** | The separate **Layout** choice (each theme keeps its own) · day coverage, which the plan and unlogged time now cover |

## 2. Buttons and screens

### What is wrong

The table shows the apps before [the fixes](#what-was-fixed).

The person who said every button looks the same was right. On the PC almost every action uses one grey outline, `QuietButton`, in over 200 places. There is no shared main button, so its style was copied by hand in at least nine variants. On the phone the shared button is either blue or outlined. **It has no red version at all.**

| Action | Today | Should be |
|---|---|---|
| **Delete entry**, **Delete** an activity (both apps) | Grey, at once, **no undo** | Red text, Undo |
| Delete a window rule (PC) | Grey, at once, no undo | Red text, Undo |
| **Merge a tag or category** (PC) | Happens the moment you pick a name in the list | Ask first |
| **Merge a person** | Says it can't be undone. Grey on the PC, **blue** on the phone | Filled red in the question |
| Delete a day's screen time; Ignore an app and delete its time | Red on the PC, **blue** on the phone | Filled red on both |
| Remove a goal | Red on the PC, grey on the phone, at once on both | Red text, Undo |
| Disconnect from the hub; Remove an API key | Grey, at once | Red text, ask first |
| Restore a hub backup; Start fresh | Asks first, in grey | Filled red in the question |
| Delete a task, routine or taught command | Grey, with Undo | Red text. The Undo is right |
| Remove a device (PC) | Asks first, in red | **Already right: copy this one** |

The opposite is wrong too. **Finish** in setup, **Turn on** for screen time and **Save goal** are grey although they are the main thing to press.

### Four kinds of button

| Kind | Looks like | For |
|---|---|---|
| **Main** | Filled with the accent colour | The one thing this screen is for. At most one in a form or card |
| **Normal** | Grey outline | Other actions |
| **Quiet** | Text only | Cancel, Back, Close, Not now |
| **Danger** | Red text with a bin icon. Filled red only for the last step of a question | Anything that deletes, disconnects or can't be undone |

Rules that keep it right:

1. **Never colour alone.** Danger always has its icon and a verb. Some people can't tell red from green, and you can now pick a red accent colour.
2. **Can it be undone?** Do it at once and show Undo for 10 seconds. **Can't it?** Ask first, say what is lost, name the action on the button (*Delete 42 entries*, not *Yes*) and put the focus on Cancel.
3. **Danger sits last and apart**, never between two normal buttons.
4. **A check keeps it that way.** One `Button` with a required kind in each app, a check in `pnpm standards:check` that refuses a hand-made accent or danger button, and a screenshot test that shows all four kinds in every theme. Every theme already has a tested `danger` colour.

### The words

| Word | Means |
|---|---|
| **Delete** | It is gone from your data on every device |
| **Remove** | It leaves this list; the thing itself stays |
| **Forget** | The AI stops using it |
| **Archive** | Hidden, and it can come back |
| **Won't do** | The task stays, struck through, and isn't counted as missed |

### Calmer screens

- **Show buttons when they are wanted.** On the PC every activity always shows a category list, *Edit numbers* and *Delete*. Six entries are about 18 controls. Show the category as plain text, and the controls on hover, on keyboard focus or when the entry is opened.
- **Show status only when something is wrong.** *✓ Organized* on every row says nothing. Show only *Waiting* and *Couldn't organize*.
- **Don't say things twice.** *Lunch: dal, rice and a cucumber salad* appears as the entry and again as its activity. Hide the second line when it adds nothing.
- **Group the task menu.** **More** opens nine equal controls in a row. Make it a menu: *Done with a note, Partly done* · *Tomorrow, Next week, Pick a date* · *Remind, Repeat* · *Won't do, Delete*.

## 3. The big picture

Avchetan makes one promise: **say it once, and it is remembered, organized and brought back when it matters.** Three loops carry it, and every feature should make one of them better.

| Loop | How it stands | What would help most |
|---|---|---|
| **Say it → it is filed correctly** | The weakest. In the last full test on record (November 2026), the free model for Home Hub (`granite4.2:8b`) got 47 of 65 examples right, about **72%**. The [vision](vision.md#success-criteria) asks for 90% | Accuracy, and quick fixing |
| **Plan → do** | Strong and new. Its parts are spread over four features | One *To do* list |
| **Look back → learn** | Rich, but spread over the brief, week card, trends, screen time and Ask | One Insights page, and findings that lead to an action |

**Organizing accuracy is the feature with the most impact.** Trends, promises, the brief, patterns and Ask all repeat its mistakes. It is scheduled last, after the hub-only PC. The live run showed that part of it is [the app's own checks](#two-checks-that-spoil-correct-answers), which are quick to fix, and that the full test should be run again after that.

### Suggested order

| Release | What | Size |
|---|---|---|
| **v0.12.0** (in progress) | Fix the two [wrong checks](#two-checks-that-spoil-correct-answers), and find the entries already filed on a wrong day. Finish the day planner. Add Undo for entries and activities, and the phone's missing Ask | S–M |
| **v0.12.1 — Safe buttons** | The four kinds of button, the table above, the words, the check | S–M |
| **v0.13.0 — Simpler** | Five places, Today's order, the Inbox, names, six Settings tabs, shorter setup, date pickers | L |
| **Two weeks of use** | No new features. Write down what annoys you, and read the usage count | — |
| **v0.14.0 — Organizing accuracy** | [As planned](../roadmap.md#later--unscheduled), plus the [quality meter](#monitoring) | M |
| **v0.15.0 — It notices** | The first picks from [§5](#5-beyond-what-you-asked-for) | M |
| **Later** | The hub-only PC, when a PC that is off is a problem you really meet | M |

### Step 0: find out what is used

Before hiding or removing anything, count it. Most of it can be counted from rows that exist already: entries by source (typed, voice, widget, share), routine ticks, plans, goals, taught commands and window rules. Show it under **Settings → About → What you use**. It stays on the device and is never sent. Anything not used for 60 days is a candidate for *Advanced*, then for removal.

### Keeping it simple

- **One in, one out.** A plan for a new feature names what it replaces, merges or hides.
- **Use it before the next one.** At most one feature release every two weeks.
- **The sentence test.** If a feature can't be explained in one sentence without a new word, it isn't ready.
- **A shorter roadmap.** Keep only *Now*, *Next* and *Later* in `roadmap.md`. Move finished releases to a `history.md`; today they are most of the file, and the first paragraph lists every release.
- **Specs of shipped features are history.** Mark them so, and keep one short page that says how the app works now.
- **A two-page quick start** in front of the full guide.

## 4. Features worth adding

Few on purpose. All run free and on your own devices, and each makes an existing loop stronger.

| | What you get | Why it is worth it | Size |
|---|---|---|---|
| ★ | **Quick check**: when code finds an entry doubtful (a number not in your words, sleep over 16 h), the Inbox asks one question with one-tap answers | Turns mistakes into teaching, where the accuracy problem is. The code checks are [already planned](../roadmap.md#later--unscheduled) | M |
| ★ | **Your phone's calendar, read only**: meetings block time in *Plan my day* | A plan that doesn't know your meetings is wrong by 10 am. Android gives this on the device, with no account or cloud | M |
| ★ | **Photo to entry**: photograph a receipt, a whiteboard or a label, and its text becomes an entry | The biggest gap in capture. Android and Windows can both read text offline. The picture is deleted afterwards, as voice recordings are | M |
| | **Health Connect, read only**: steps, sleep and workouts from a watch or the phone | No more typing sleep, and much better patterns | M |
| | **Restore this device from a backup, in the app** | Backups you can't restore yourself are only half a safety net | M |
| | **Pinned questions**: keep an Ask question, such as *How much did I spend on food this month?*, and see it answered fresh | Turns Ask into your own dashboard without building one | S |

## 5. Beyond what you asked for

Today Avchetan answers when asked. The next step is that it **notices, and then offers to act**.

### The rule that keeps it trustworthy

Every automation climbs three steps, and only you move it up:

1. **Suggest**: *You log "watered plants" every Sunday. Make it a routine?*
2. **Do it, with Undo**: offered after you accepted the same suggestion five times.
3. **Do it quietly**: only if you choose it, and always listed in *What Avchetan did*.

Code finds and counts; the AI only puts it into words, as in the [weekly review](weekly-review.md). At most **one** notice a day, and a dismissed one doesn't return for a month. Without that limit these features would bring the clutter back.

### Detection

| What it notices | Example | Size |
|---|---|---|
| ★ **A task you keep moving** | *You moved "Call the bank" 4 times. Split it, give it a time, or won't do?* Needs a small counter on tasks, as moves aren't stored today | S |
| ★ **Something that went quiet** | *You ran every week until 3 weeks ago.* Also for a project or a person | S |
| **A promise at risk** | *You owe Priya the slides tomorrow, and nothing is planned for it* | S |
| **A slow change** | Sleep a little shorter each week, or knee pain more often, compared with **your own** usual. It says what you logged and never gives medical advice | M |
| **A day that is too full** | *You planned 9 h. You usually finish about 5* | S |

### Recognition

| What it recognises | Example | Size |
|---|---|---|
| ★ **A habit you never set up** | Three similar entries on the same weekday become a suggested routine | M |
| **Money that repeats** | The same amount and name each month: *Looks like a subscription. 4 so far, ₹2,100 a month* | M |
| **How long things really take** | *Reports take you 2 h 40 min, not 2 h*, used by the planner | S |

### Automation

| What it does | Example | Size |
|---|---|---|
| ★ **A plan waiting in the morning** | A draft at 8:00 from due tasks, routines and your calendar. One tap keeps it, and nothing is saved before that | M |
| ★ **Closing the day** | In the evening, one card: what is left, with *Move all to tomorrow*, and the unlogged work with *Log all* | S |
| **Before you meet someone** | *Aman at 3 pm: you owe Aman 1 thing, and last time you spoke about the trip* | M |

### Monitoring

Avchetan should also watch **itself**.

| What it watches | Example | Size |
|---|---|---|
| ★ **Organizing quality, on your real entries** | *You corrected 6 of your last 100.* Counted from edits that are already marked, and shown for each AI model, so you can see which one is best **for you**. The test examples can't tell you that | S |
| ★ **One light for everything** | Green when capture, organizing, sync, backups and the hub are fine. Otherwise one sentence and one button | S |
| **Backups that are tested** | Once a month the newest backup is opened and its entries counted: *Backup checked: 4,212 entries* | S |

### Advancement: small experiments on yourself

*Sleep before 11 for two weeks: does my energy change?* You choose the change and the number to watch. Avchetan compares the two weeks with the four before and shows the days behind the answer, and it says so when there are too few days to tell. The parts exist already: routines, 1–5 scales and the pattern counting. Few trackers do this well, and it is the best reason to keep logging. Size: M.

**If you build only three from this section:** the quality meter, *a task you keep moving* and *closing the day*. All are small, use data you have, and are useful every day.

## What this changes in your earlier decisions

These were your choices, so each needs your yes.

| You decided | This proposes |
|---|---|
| Six themes with a free choice of layout | Keep the six themes; each uses its own layout |
| Four tab bars on the phone | One |
| The hub-only PC next, accuracy after it | Accuracy first, the hub-only PC later |
| Day coverage as an option | Merge it into *Where the day went* |
| No calendar connection ([non-goal](vision.md#non-goals-for-now)) | Read the phone's own calendar, never write to it |
| No timed triggers for [taught commands](teach-avchetan.md) | Unchanged. The morning draft and closing the day are built in, and save nothing by themselves |

**Kept as it is:** instant capture without a network, the original text never changed, everything free to run, private entries, Undo, and the AI never choosing a number.

## Questions to decide

One at a time, in this order.

| # | Question | Recommendation |
|---|---|---|
| 1–3 | The wrong checks, Undo, the phone's missing Ask and safe buttons | Done ([what was fixed](#what-was-fixed)) |
| 4 | Agree to five places and one phone tab bar? | Yes |
| 5 | Agree to the new names? | Yes, and choose *Inbox* or *Needs you* |
| 6 | Move accuracy ahead of the hub-only PC? | Yes, unless your PC is often off when the phone needs it |
| 7 | Remove the separate Layout choice? | Yes, after the usage count |
| 8 | Allow reading the phone's calendar? | Yes, read only and off by default |
| 9 | Which three from §5 come first? | The quality meter, a task you keep moving, closing the day |

## Related

[Vision](vision.md) · [Roadmap](../roadmap.md) · [New look](new-look.md) · [Feature audit, November 2026](feature-audit-2026-11.md) · [Open questions](../open-questions.md)
