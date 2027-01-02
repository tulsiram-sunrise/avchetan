# Day planner

> **Status: released** in [v0.12.0](../roadmap.md#v0120--the-day-planner) on 2027-01-02; planned in detail on 2027-01-01 ([R52](../open-questions.md#resolved)), built in [these steps](#plan). The idea and its main choices are from 2026-12-31 ([R48](../open-questions.md#resolved)). Storage and the split between AI and code: [ADR-0046](../decisions/0046-day-plans-synced-tables.md).

Say what you have to do and when you are free, and Avchetan makes a timetable from it.

## Why

Avchetan knows what is due and what was done, but not when the work will be done or whether it fits in the day. A task has a due day and no hours, and nothing says that a day is too full.

## What you ask for decides what you get

| You say | You get |
|---|---|
| *Plan tomorrow, I'm free 10 to 6: report 2h, gym, call the bank* | **A day plan** for the dates named, one to three days |
| *Help me make a daily routine: I work 9 to 6, want to exercise, read, and sleep by 11* | **A regular schedule** that repeats, saved as [routines](tasks-routines-reminders.md#3-routines) |

When the words don't make it clear, the preview says which one it made and offers the other. With no day named, it is today. Nothing is saved before you check it.

## 1. A day plan

```
10:00–12:00  Finish the report   2 h
12:10–12:25  Call the bank       ~15 min
13:00–14:00  Lunch               (routine)
17:00–18:00  Gym                 ~1 h (your usual)
Didn't fit:  Clean the garage (3 h) → another day?
```

**What goes in.** What you typed comes first. If free time is left, open tasks that are overdue or due by that day are listed to tick. None is added by itself. A typed item that matches an open task's title is linked to it, and the preview says so. One that matches a routine with a time that day isn't added twice.

**New work becomes a task** due that day, when the plan is saved. Breaks, meals and free time stay only in the plan. A choice on each new item in the preview (*New task*, *Only in the plan*) changes which it is.

### Free hours

1. The hours you give (*free 10 to 6*).
2. Else the day's routines with **Tasks can go here** on.
3. Else 09:00 to 17:00, filled in and marked as a guess.

The preview always shows them, and they can be changed there. For today, hours that have passed don't count.

**Tasks can go here** is a switch on each routine that has a time window. It is on for the *Work hours* starter and off for everything else. A routine with it off blocks its window, also inside hours you said are free. So *Lunch* keeps its hour. A paused routine, or a day marked skipped, blocks nothing. For a routine whose window is only when it may be done (*take medicine, 08:00–12:00*), turn the switch on; the guide says so.

### How long things take

A length you typed is used as it is. One you didn't type is marked `~`, and one tap changes it. It comes from the first of these that has an answer:

1. **Your usual:** the median of your last five similar things, when there are at least two in the last year. They are activities you logged with a duration, and planned items whose length you corrected. The same title counts before a similar one; two titles are similar when they share at least half of their words (*gym* and *gym with Asha*, not *call Mum* and *call the bank*).
2. **The AI's guess**, between 5 minutes and 8 hours.
3. **30 minutes.**

### Placing

Code does this, the same way each time for the same input:

1. Items with a fixed time go at that time, also outside the free hours (*call Mum at 8 pm*). A time the model gives is dropped when your words say it only of another item (*gym at 5pm, call the bank*).
2. Then tasks that are overdue or due that day, then the rest in the order typed. Each takes the first gap it fits in whole.
3. *In the morning*, *afternoon* or *evening* keeps an item to 06:00–12:00, 12:00–17:00 or 17:00–22:00. An item said to be in the evening may go there even when your free hours end earlier, but not before you are free that evening.
4. **A break of 10 minutes** follows an item of an hour or more. None follows a short one, and none is needed before a routine. A break is left out when an item wouldn't fit otherwise. **Breaks in a day plan** on the Routines page changes the length or turns breaks off, on every device.
5. Starts are rounded to 5 minutes.

**What doesn't fit is said**, never squeezed in, with *Another day*. For a new item that sets the day its task is due. For an existing task it asks before changing its due day. An item isn't split by itself: a 3-hour one with two 2-hour gaps doesn't fit, and you can enter it as two.

**Ticking an offered task never pushes out something you typed.** If both don't fit, the ticked one is listed under *Didn't fit*.

Two fixed items at the same time stay where you put them, and the preview says that they overlap.

### The preview

A list for each day. Every item can be renamed, moved up or down, given another time or length, or removed, and the rest is placed again. An item you moved or gave a time stays there, until *Any time* frees it again; nothing can be moved past an item whose time you set. An item that is one of your tasks is renamed on the Tasks page, not here. **Save** makes the plan and its tasks in one transaction, and one Undo takes both back.

If the day already has a plan, the preview says so and offers **Add to it** or **Replace it**. Replacing keeps the items already done.

## 2. During the day

**Today shows the plan**, with the current item marked and routines drawn in at their times. On other days, the Days view shows that day's plan.

- **Done is one tap.** It marks the item and its task done. Done from elsewhere (the Tasks page, `/done`, an entry), the task's item in the plan is done too, since the plan reads it from the task.
- **How long it took:** a small line under it, *took about 1 h 30 min*, can be tapped to correct. The number runs from the item's start to your tap when that is between half and twice the planned length, else it is the planned length. **Only a length you corrected is stored**, so a late tap never spoils later guesses. It isn't logged as an activity and doesn't change day coverage.
- **Replan from now** moves what is left into the hours that are left, and shows the preview first. Done items stay. A fixed item that hasn't started keeps its time, and one in progress stays where it is. One whose time has passed is placed like any other. The rest keeps the order it was planned in. What has no room any more leaves the plan when you save, as the preview says; its task stays open.
- **Edit** opens the same preview. **Remove plan** has Undo and leaves the tasks alone.
- **Notify me at each start** is a switch on each plan, off at first. Only devices set to ring use it. With the [app lock](app-lock.md) on, or for a private task, the notification says *Next in your plan* instead of its name. On the phone these share the next 50 that are handed to Android with the task reminders. `loadRings` in `packages/core` makes the one list both apps use. A task whose reminder is at the minute it starts rings once, and a PC that was asleep shows a missed start only while the item is still on.

A task's own due day and reminder don't change when it is planned. A renamed task is renamed in the plan, a cancelled or deleted one leaves it.

## 3. A regular schedule

The preview lists routines: title, days, time window, whether it is counted as happening or ticked off, and *Tasks can go here*. Work and sleep are counted as happening, the rest is ticked off.

- Fixed times stay. What has no time is placed by the same code around them, on a day where all of them happen, and around the routines you already have. It goes in the free hours you gave, else between the end of your night and its start, else between 07:00 and 22:00. What has no room is saved without a time, and the line says so. Work and sleep with no time said are 09:00 and 23:00, as the starters.
- Only meals and rests go inside work hours. *Breakfast*, *lunch* and *dinner* go to the morning, the afternoon and the evening.
- Work with no days said is Monday to Friday, with *Tasks can go here* on. Everything else is every day, with it off.
- An existing routine with the same title is shown as a change to it (*Sleep: 23:30–07:00 → 23:00–07:00*), not as a second one. *Work* and *sleep* also change the *Work hours* and *Sleep* starters. What you didn't say stays as it is, and a paused one runs again.
- A line whose time is taken by another routine on a day they share says so.
- Each line has a tick, and **Edit** opens the same form as on the Routines page. **Save** adds or changes the ticked ones, and one Undo takes them all back.

## 4. Where it is

| | |
|---|---|
| **Plan my day** | A button on Today, on both apps. It opens a page with a text box, the day, the free hours and your open tasks to tick |
| `/plan <what you want>` | In the capture box on both apps. It opens the same page with the words already read. `/plan` alone opens it empty |

Both apps can make, change and replan. The phone's **Plan** tab keeps its name and its content (tasks and routines), and the new page is titled *Plan my day*.

**Without a model** the same page works: add items by hand, tick tasks, set the free hours. Only reading your words needs one.

## 5. What the AI sees

One request with its own prompt, `plan.v1`: **the words you typed and today's date and weekday**. Never tasks, routines, entries, past lengths or category names. The device matches those itself.

It returns whether it is a day plan or a schedule, the days, the free hours, and up to 30 items with a title, and a length, time, end or part of the day only if you said one, a guessed length, and whether it is work or a break; for a schedule also the days it repeats on, if you said them, and whether it is your working hours or your night. Code checks it with Zod. It turns day names into dates itself and refuses a length, time or day that is out of range. A bad answer gets one more try, then `llm_invalid_output`, and your words stay in the box. Small models fill in details nobody typed, so code also checks the answer against your words: a time whose hour you didn't type is dropped, and so are minutes you didn't type (*sleep by 11* is 23:00), today counts as the day only when you said it, and a length you typed is yours even when the model calls it a guess or leaves it out. Free hours that come back as 10:00 to 06:00 are read as until 18:00. *7 to 9 pm* that comes back as 07:00 to 21:00 starts at 19:00: the one *pm* is for both, unless the first number is the larger (*10 to 6 pm*).

**Which model:** as for teaching: the hub's answers model through `POST /v2/plan`, else this device's own. A hub without the route gives `hub_outdated`.

## 6. The daily brief

One line, counted by the app: *Your plan: 4 of 6 done.* It is counted live when the brief is shown, like the tasks that rolled over, so it isn't saved with the brief and the model isn't given it. A planned task that wasn't done is named once, under what was missed, as now. Things without a task, such as a walk, count in the line but aren't named. The next plan offers the task as overdue. A plan never moves anything to the next day by itself.

## Edge cases

| Case | What happens |
|---|---|
| Past midnight | The item belongs to the day the plan started. A plan can run until 12:00 the next day |
| Another time zone | The times are the clock on the wall: 10:00 stays 10:00 where you are |
| A daylight-saving day | Days count as 24 hours, as in day coverage |
| Two devices change one item | The last change wins, for that item only |
| Two devices plan the same day offline | One plan with the items of both. Overlaps are marked, and **Replan from now** sorts them out |
| A routine changed after saving | Today shows the routine's new time and marks an overlap. The plan isn't changed by itself |
| Everything is too long for the day | All of it is listed under *Didn't fit*, and Save is off until something is placed. A plan that exists can still be saved when something in it is done or goes to another day |

## Errors

New codes, each with a fix and a [troubleshooting](../user-guide/troubleshooting.md) section: `plan_needs_model` (plan by hand, or set up a model), `plan_nothing_found` (no item or time in the words, with an example).

## Privacy

A plan is your words, so it is treated like an entry: synced only to your own hub or server, included in exports, never logged. Logs hold the number of items, how many were placed and the time taken. A plan item linked to a task doesn't copy the title, so a private task's title isn't written in a second place, and a notification says *Next in your plan*. `!private` has no effect in the plan's box, since a plan isn't an entry; the guide says so.

## Plan

One PR per step, merged before the next. Each visible step is tried in the demo copy first.

| Step | What |
|---|---|
| 1 | Storage: the `day_plans` and `plan_items` tables and the routine switch's column in both dialects, repositories, shared write actions, sync tests (also with an edit from an app that lacks the new column) ✅ 2027-01-01 |
| 2 | Placing and lengths in `packages/core`, with no screen: free hours, blocks, order, breaks, guesses, replanning ✅ 2027-01-01 |
| 3 | *Tasks can go here* on the Routines page of both apps, and the break setting ✅ 2027-01-01 |
| 4 | The PC: *Plan my day* by hand, the preview, the plan on Today and in the Days view ✅ 2027-01-01 |
| 5 | The PC during the day: done, *took about*, Replan from now, edit, remove, Undo ✅ 2027-01-01 |
| 6 | The AI: the prompt, `/plan`, `POST /v2/plan`, the live test with a free model ✅ 2027-01-01 (7 of 8 texts with granite4.2:8b in Ollama; the miss calls a lunch with someone a task) |
| 7 | A regular schedule, on the PC ✅ 2027-01-01 (all 10 live texts read with granite4.2:8b, two of them after a fix in the code's check) |
| 8 | The phone: all of steps 4 to 7 ✅ 2027-01-01 (tried on the emulator with granite4.2:8b; a real phone is part of step 11) |
| 9 | Notifications on both apps, the brief's line ✅ 2027-01-01 |
| 10 | The guide ([Plan my day](../user-guide/day-planner.md), linked from the page in both apps), privacy, troubleshooting; a review ✅ 2027-01-02 |
| 11 | Test build, release v0.12.0 ✅ 2027-01-02 |

## Done when

- *Plan tomorrow, I'm free 10 to 6: report 2h, gym, call the bank* gives a plan with no overlap, with guessed lengths marked, and is saved with its tasks by one button and undone by one Undo.
- Placed items never overlap each other or a blocking routine, and every item is either placed or listed under *Didn't fit* (a test with many random days). Two fixed times the user set are the only exception.
- A plan made on the PC shows on the phone after a sync. Done there marks the task done on both.
- The planning request holds no task, routine, entry or category name (fetch spy test).
- Everything except reading the words works with no model set and offline.
- The brief names a missed planned task once.
- The guide has a page with examples to copy.

## Not in this version

- Reading or writing Google or Outlook calendars ([vision](vision.md#non-goals-for-now)). Meetings are typed in.
- Changing a saved plan without being asked.
- Planning a whole week hour by hour.
- Splitting a long item by itself, and dragging items with the mouse or finger.
- Logging a finished item as an activity.
