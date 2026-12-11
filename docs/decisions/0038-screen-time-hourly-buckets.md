# 0038 — Screen time is kept as synced hourly buckets and focus blocks, collected in Rust and recorded in TypeScript

- **Status:** Proposed (planned 2026-12-12; finished on Day 2 of [v0.8.0](../roadmap.md#v080--screen-time), when the tables are built)
- **Date:** 2026-12-12
- **Builds on:** [window context](../product/window-context.md) (the foreground window, rules, the deny-list), [ADR-0021](0021-server-organizes-as-a-device.md) (the hub's own device), non-negotiable rules 2, 3, 4 and 10

## Context
v0.8.0 counts how long each app is in front on the PC ([screen time](../product/screen-time.md)). Windows reports a foreground change many times an hour. Storing each one as an entry would wake extraction, embeddings and sync hundreds of times a day, and would keep window titles that say far more than an app name. The brief, the weekly review, Ask and trends need totals per day, hour, app and project, plus unbroken stretches of work.

## Decision
Decided with the user on 2026-12-11 and 2026-12-12 ([R31](../open-questions.md#resolved)):
- **Rust only collects; TypeScript decides.** `screen_time.rs` keeps finished sessions in memory (foreground hook, idle, lock and sleep). Every 5 minutes, and on lock, sleep, pause, quit and at midnight, the webview takes them, filters them (deny-list, ignored apps), matches rules (`matchRules`), splits them into local hours, finds focus blocks, and writes through the repository layer in one transaction. The Rust buffer is cleared only after the write succeeds.
- **Three synced tables:** `screen_buckets` (one device, one date, one hour, one app, one project: seconds and visits), `focus_blocks` (start, end, project or app, and the activity it was logged as), `screen_ignored_apps`. No sessions and no window titles are ever stored.
- **IDs are derived** (`derivedId`): a bucket from device, date, hour, app and project; a focus block from device and start; an ignored app from its file name. Retries and repeated writes meet the same row.
- **A write adds, it never replaces** (`active_sec = active_sec + n`). Writing totals would let a restart, whose buffer starts empty, overwrite the hour's earlier seconds. Adding to a soft-deleted bucket starts it again at `n`.
- **Only the recording device adds time to its buckets.** Other devices only delete, or move a finished hour's time to a project (adding to the target bucket, soft-deleting the source). The current hour is never moved. So last-write-wins on a whole row never has two devices changing the same seconds.

## Alternatives considered
- **Each switch as an entry (`raw_logs`).** Every switch would go through extraction, embeddings and sync. Rejected.
- **Local only, with a switch to start syncing** (the first outline). The hub's brief and Ask, and the phone, couldn't see it, and switching on would have to queue the whole history. Rejected by the user for "synced like everything else".
- **Writing the hour's total on each flush.** Simple to read, but a restart mid-hour would lose time. Rejected for adding.
- **The longest streak inside each bucket** (`max_streak_sec`, the first outline). It can't show a block that crosses an hour or allows short breaks. Rejected for focus blocks as their own rows.
- **Rules matched in Rust.** Two implementations of `matchRules` to keep equal. Rejected: Rust collects, TypeScript matches.
- **Keeping title groups.** Titles name documents, chats and pages, and would sync. Rejected: titles are used only in memory for rules.

## Consequences
- A crash loses at most the last 5 minutes; nothing is counted twice.
- About 50–150 buckets a day on a PC in daily use; small rows, fine for sync and the phone.
- A rule with a title part can't be applied to the past, because titles aren't kept; app-only rules can (*Assign to project* offers the last 7 days).
- The phone's own collector (v0.8.x) writes the same tables with its own device ID, so combined totals need no change to the schema.
- To be filled in on Day 2: indexes, the migrations, and what the review changes.
