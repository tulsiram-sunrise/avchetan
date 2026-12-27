# 0042 — Screen time goals are a synced table; progress is worked out, never stored

- **Status:** Accepted (decided 2026-12-27, [R46](../open-questions.md#resolved); the table and progress built on Step 1 of [v0.10.1](../roadmap.md#v0101--screen-time-goals-and-find-my-pc))
- **Date:** 2026-12-27
- **Builds on:** [ADR-0038](0038-screen-time-hourly-buckets.md), [ADR-0032](0032-sync-tolerates-unknown-values.md), [screen time goals](../product/screen-time-goals.md#1-goals-and-soft-limits), non-negotiable rules 2, 3, 4, 9 and 10

## Context
R34 decided goals such as *YouTube at most 30 min a day* and *Engineering at least 3 h*, shown on the card, the phone's widget and, if wanted, as a notification. A goal set on the PC has to count and show on the phone too.

## Decision
- **A new synced table `screen_goals`** in both dialects, migrations `sqlite/0014_screen_goals` and `pg/0021_screen_goals`, in the parity test:

  | Column | Notes |
  |---|---|
  | `id` | `derivedId('screen_goal', subject, app in lower case or project ID or devices, direction)` |
  | `subject` | `app`, `project` or `total` |
  | `app`, `app_name` | For `app`: the key screen time uses (`Code.exe`, `com.slack`) and its name; else null |
  | `project_id` | For `project`; else null |
  | `devices` | `all`, `pc` or `phone`; only a `total` may be other than `all` |
  | `direction` | `at_most` or `at_least` |
  | `minutes` | 1 to 1,440, for a calendar day |
  | `on_card`, `on_widget`, `notify` | The three switches; true, true, false when made |
  | sync columns | `created_at`, `updated_at`, `updated_by_device`, `deleted_at` |

- **The derived ID** means two devices making the same goal write the same row and the last change wins. Changing a goal's subject makes a new one.
- **Progress is computed** by one function in `packages/core/src/screen-time/` from the day's buckets, for the card, the widget and the notification. Nothing about it is stored or synced.
- **An app goal covers apps as an app rule does** (`appRuleCovers`): a PC program's goal also counts the phone's app of the same name.
- **Notified today** is a device setting (`screen.goals_notified`: goal ID and date). A device notifies when its own new time counts toward a goal that is passed or reached, once a day per goal on that device. It marks the goal in one transaction before showing the notification (`takeGoalNotices`).
- **A subject, device or direction this version doesn't know** (from a newer device) syncs on unchanged and isn't shown.

## Alternatives considered
- **A list in `preferences`** (ADR-0040). One row for all goals: two devices each adding a goal would lose one, and 4,096 characters is a limit to run into. Rejected.
- **A device setting.** The other device wouldn't know the goal. Rejected.
- **Storing each day's result.** It would sync a row per goal per day and go wrong when late time arrives from another device. Rejected; the consequence is that past days show no goals.
- **A synced "already notified" mark.** Sync is slower than the moment it guards, so both devices could still notify. Rejected.

## Consequences
- **Update order: the hub first.** An older hub refuses the table and the goals wait on the device (R40).
- A goal that counts both devices can notify twice in a day, once on the PC and once on the phone. Only the device that crossed the number notifying (the first plan) would tell nobody when a sync did it, for example 20 minutes on each device toward a 30-minute limit.
- *Ignore app* also deletes that app's goals, in the same transaction.
