# 0046 — A day plan is two synced tables; the AI reads the words and code places the items

- **Status:** Accepted (decided 2027-01-01, [R52](../open-questions.md#resolved)); the tables and write actions built on Step 1 of [v0.12.0](../roadmap.md#v0120--the-day-planner)
- **Date:** 2027-01-01
- **Builds on:** [ADR-0031](0031-routine-days-derived-rows.md), [ADR-0032](0032-sync-tolerates-unknown-values.md), [ADR-0044](0044-taught-recipes-synced-table.md), [day planner](../product/day-planner.md), non-negotiable rules 1, 2, 4, 5, 6, 9, 10 and 13

## Context
A plan gives work an hour on a day. It is made on one device, shown and changed on all of them, and must work with a small local model or none. Small models read a sentence well, but add up hours badly and leave overlaps.

## Decision
- **Two new synced tables** in both dialects, migrations `sqlite/0018_day_plans` and `pg/0025_day_plans`, in the parity test:

  | `day_plans` | Notes |
  |---|---|
  | `id` | `derivedId('day_plan', plan_date)`: one plan for a day, also when two devices make it |
  | `plan_date` | The user's local date |
  | `free_hours` | JSON, checked by Zod: a list of from and to minutes, needed to replan |
  | `notify` | Off when made |

  | `plan_items` | Notes |
  |---|---|
  | `id` | `newId()` |
  | `plan_id` | Its day plan |
  | `task_id` | The task, when it is one |
  | `title` | Only when there is no task |
  | `kind` | `work` or `break` |
  | `start_min`, `length_min` | Minutes from the plan day's midnight, by the clock on the wall. At most 2160, so an evening can run past midnight |
  | `fixed` | The user set the time |
  | `length_source` | `given`, `usual`, `ai` or `default`: shows `~` for the last three |
  | `part` | `morning`, `afternoon` or `evening` when asked for, so replanning keeps it (added in step 2, migrations `sqlite/0019` and `pg/0026`) |
  | `done_at` | Only for items without a task. Otherwise the task's own state counts |
  | `actual_min` | Only when the user corrected it |

  Both have the usual sync columns.
- **The task is the truth.** An item never copies its task's title or done state, so there is nothing to keep in step and a private title isn't written twice. Planning changes neither the due day nor the reminder.
- **Routines aren't copied into a plan.** They are drawn from the `routines` table when the plan is shown.
- **`routines.holds_tasks`**, nullable. Empty means the default: on for the row whose ID is the *Work hours* starter's, off for every other. So existing routines get the decided default with no rewrite of synced rows.
- **The AI reads, code arranges.** One `generateStructured` call (`plan.v1`) turns the words into items and hours. A pure function in `packages/core` places them: same input, same plan. The model never sees or returns a timetable, and never gets a task, routine or past length.
- **A regular schedule makes `routines` rows,** through the existing write actions. There is no second way to repeat.
- **Saving is one transaction:** the plan, its items and its new tasks, with one entry in the undo stack. A save names the items it adds, changes and removes, so one that another device added or ticked meanwhile is left alone. No network is waited for.

## Alternatives considered
- **Start and end hours on `tasks`.** No new table for work, but breaks and meals have no place, a task planned on two days doesn't fit, and it would mix up with the reminder. Rejected.
- **Only `plan_items`, with no plan row.** The free hours and the notification switch have no place, and replanning needs the hours. Rejected.
- **The whole plan as one JSON row.** Simple to replace, but ticking on the phone while editing on the PC would lose one of the two. Rejected.
- **The model makes the timetable.** Less code, but overlaps and wrong sums, a different plan each time, nothing without a model, and it would need the tasks. Rejected.
- **UTC times.** Right for a meeting with someone elsewhere, but wrong for *gym at 17:00* after a flight. Rejected; rule 5 already keeps calendar dates local.

## Consequences
- **Update order: the hub first,** as for every new table (R40). An older hub refuses the tables and plans wait on the device.
- An older device that edits a routine doesn't know `holds_tasks`. Its edit doesn't clear the value: the column is marked `keepWhenMissing`, so a row that comes without it leaves the stored one, on the hub and on devices. Other nullable columns still read as null when missing.
- Two devices that plan the same day offline get one plan with both sets of items, which can overlap. They are marked, not repaired without asking.
- Removing a plan and making it again brings back the same row.
- Code must decide every tie, so each rule in the spec has a test.
