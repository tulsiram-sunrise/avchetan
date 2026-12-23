# 0038 — Screen time is kept as synced hourly buckets and focus blocks, collected in Rust and recorded in TypeScript

- **Status:** Accepted (planned 2026-12-12; finished 2026-12-18 on Day 2 of [v0.8.0](../roadmap.md#v080--screen-time), when the tables were built)
- **Date:** 2026-12-12
- **Builds on:** [window context](../product/window-context.md) (the foreground window, rules, the deny-list), [ADR-0021](0021-server-organizes-as-a-device.md) (the hub's own device), non-negotiable rules 2, 3, 4 and 10

## Context
v0.8.0 counts how long each app is in front on the PC ([screen time](../product/screen-time.md)). Windows reports a foreground change many times an hour. Storing each one as an entry would wake extraction, embeddings and sync hundreds of times a day, and would keep window titles that say far more than an app name. The brief, the weekly review, Ask and trends need totals per day, hour, app and project, plus unbroken stretches of work.

## Decision
Decided with the user on 2026-12-11 and 2026-12-12 ([R31](../open-questions.md#resolved)):
- **Rust only collects; TypeScript decides.** `screen_time.rs` keeps finished sessions in memory (foreground hook, idle, lock and sleep). At the *Save every* interval (a setting, 1–60 minutes, 15 by default), and on lock, sleep, pause, quit and at midnight, the webview takes them, filters them (deny-list, ignored apps), matches rules (`matchRules`), splits them into local hours, finds focus blocks, and writes through the repository layer in one transaction. The Rust buffer is cleared only after the write succeeds.
- **Three synced tables:** `screen_buckets` (one device, one date, one hour, one app, one project: seconds, visits and the longest visit), `focus_blocks` (start, end, project or app, and the activity it was logged as), `screen_ignored_apps`. No sessions and no window titles are ever stored.
- **IDs are derived** (`derivedId`): a bucket from device, date, hour, app and project; a focus block from device and start; an ignored app from its file name. Retries and repeated writes meet the same row.
- **A write adds, it never replaces** (`active_sec = active_sec + n`). Writing totals would let a restart, whose buffer starts empty, overwrite the hour's earlier seconds. Adding to a soft-deleted bucket starts it again at `n`.
- **Only the recording device adds time to its buckets.** Other devices only delete, or move a finished hour's time to a project (adding to the target bucket, soft-deleting the source). The current hour is never moved. So last-write-wins on a whole row never has two devices changing the same seconds.

## Alternatives considered
- **Each switch as an entry (`raw_logs`).** Every switch would go through extraction, embeddings and sync. Rejected.
- **Local only, with a switch to start syncing** (the first outline). The hub's brief and Ask, and the phone, couldn't see it, and switching on would have to queue the whole history. Rejected by the user for "synced like everything else".
- **Writing the hour's total on each flush.** Simple to read, but a restart mid-hour would lose time. Rejected for adding.
- **Only the longest streak inside each bucket** (`max_streak_sec`, the first outline), with no focus blocks. It can't show a block that crosses an hour or allows short breaks, and **Log as activity** needs a row. Rejected as the only record of focus; kept as a column next to focus blocks (decided 2026-12-18).
- **A fixed 5-minute write** (the plan of 2026-12-12). Rejected 2026-12-18 for the user's setting: fewer writes and syncs by default, at the cost of more time lost in a crash.
- **Rules matched in Rust.** Two implementations of `matchRules` to keep equal. Rejected: Rust collects, TypeScript matches.
- **Keeping title groups.** Titles name documents, chats and pages, and would sync. Rejected: titles are used only in memory for rules.

## Consequences
- A crash loses at most one *Save every* interval (15 minutes by default); nothing is counted twice.
- About 50–150 buckets a day on a PC in daily use; small rows, fine for sync and the phone.
- A rule with a title part can't be applied to the past, because titles aren't kept; app-only rules can (*Assign to project* offers the last 7 days).
- The phone's own collector (v0.8.x) writes the same tables with its own device ID, so combined totals need no change to the schema.
## Added on Day 2 (2026-12-18), when the tables were built
- **Decided with the user that day** (the four details the plan of 2026-12-12 had changed from their outline, asked one at a time): focus blocks **and** `max_streak_sec`; the write interval is a setting (1–60 minutes, 15 by default); visits under 15 seconds count in the total only; Rust collects and TypeScript adds up.
- **Migrations** `sqlite/0010_screen_time` and `pg/0017_screen_time`. Indexes: `logged_date` on `screen_buckets` and `focus_blocks` (every read is by day), plus `server_seq` on the hub.
- **Derived IDs** use snake_case kinds like the others (`screen_bucket`, `focus_block`, `screen_ignored_app`), the app's file name in lower case (Windows ignores case), and `none` for no project (an empty part isn't allowed).
- **Checks:** the repository (`screenTime` in `packages/db`) checks each write with Zod and throws `invalid_screen_time`; sync also checks that `hour` is 0–23 and that seconds aren't negative.
- **A focus block saved again only grows** (the later end, the larger seconds), and one the person deleted stays deleted. A deleted bucket starts again at the new write's time.
- **The repeated hour when clocks go back** falls into one bucket, so it can hold up to 7,200 seconds.
- **Updating:** an app from v0.7 skips the three tables when it pulls; a v0.8 PC whose hub is still on v0.7 keeps its screen time in the outbox (`unknown_table`) and sends it after the hub updates. Update the hub first, as always.

## Added on Day 12 (2026-12-19), from the privacy review
- **A deleted bucket or focus block is blanked** in the same transaction as its `deleted_at`: a bucket's `app`, `app_name` and `tag_paths` are emptied and its seconds and counts set to 0; a focus block's `app` is cleared and its seconds set to 0. The tombstone still syncs, so the deletion reaches every device and the hub, but it no longer says which app was used or for how long. This goes past the general rule (other synced tables keep a deleted row's fields) because *Ignore app* and *Delete screen time* promise the time is gone. A bucket that gets time again is written in full, as before.
- **Deletes go in runs of 900 IDs** (`MAX_BOUND`), so *Delete screen time → Everything* on a long history stays under SQLite's limit on bound values.
