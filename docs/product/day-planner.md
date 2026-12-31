# Day planner (draft)

> **Status: draft.** The main choices were made one at a time on 2026-12-31 ([R48](../open-questions.md#resolved)). Scheduled for [v0.12.0](../roadmap.md#v0120--the-day-planner), to be planned in detail, with an ADR, before it starts. Nothing is built yet.

Say what you have to do and when you are free, and Avchetan makes a timetable from it.

## Why

Avchetan knows what is due and what was done, but not when the work will be done or whether it fits in the day. A task has a due day and no hours, and nothing says that a day is too full.

## What you ask for decides what you get

| You say | You get |
|---|---|
| *Plan tomorrow, I'm free 10 to 6: report 2h, gym, call the bank* | **A day plan** for the date or dates named, usually one or two days |
| *Help me make a daily routine: I work 9 to 6, want to exercise, read, and sleep by 11* | **A regular schedule** that repeats |

When the words don't make it clear, the preview says which one it made and offers the other. Nothing is saved before you check it.

A regular schedule is saved as [routines](tasks-routines-reminders.md#3-routines), which already repeat and have time windows, not in a second system.

## A day plan

```
10:00–11:30  Finish the report   ~1 h 30 min
11:30–11:45  Call the bank       ~15 min
13:00–14:00  Lunch               (routine)
17:00–18:00  Gym                 1 h (your usual)
Didn't fit:  Clean the garage (3 h) → another day?
```

Decided 2026-12-31:

- **What goes in:** what you typed first. If free time is left, open tasks that are overdue or due by that day are listed to tick. None is added by itself.
- **Lengths you didn't give** are guessed and marked with `~`: from similar things you logged, else the AI's guess, else 30 minutes. One tap changes one.
- **New work becomes a task** due that day. Breaks, meals and free time stay only in the plan.
- **What doesn't fit** is said, with an offer to move it. Items are never squeezed in.
- **During the day:** Today shows the plan with the current item marked. **Replan from now** moves what is left. Notifications at each start are a switch on each plan, off at first, and only devices set to ring use it.

## How it would work

**The AI reads, code arranges.** The model turns the words into items, lengths, fixed times and free hours (one checked structured answer). Code in `packages/core` places them, so there are no overlaps or wrong sums, it can be tested, and small local models are enough. With no model, a plan can be made by picking tasks and free hours by hand.

## To settle in the detailed plan

- **Work hours:** a routine such as sleep or lunch blocks time, but work hours are when work tasks should be placed. Leaning: a switch on each routine, *Tasks can go here*, on for work hours.
- **Where a plan is stored:** leaning towards a new synced table with one row per planned item, and an optional link to its task. A task's own due day and reminder stay as they are.
- **Order of placing:** leaning towards fixed times, then due days, then the order typed; short breaks as a setting.
- **What the AI may see:** leaning towards only the typed words, with tasks and past lengths matched on the device. Private tasks never go to a cloud model.
- **Finishing:** whether marking an item done records its real length, so later guesses improve.
- **Where it opens:** a button on Today, a `/plan` command, or both, and what the phone can do.
- **The brief:** how a planned item that wasn't done is mentioned without repeating the missed task.
- **Edges:** plans past midnight, a changed time zone, two devices editing one plan.

## Not planned

- Reading or writing Google or Outlook calendars ([vision](vision.md#non-goals-for-now)). Meetings are typed in.
- Changing a saved plan without being asked.
- Planning a whole week hour by hour.
