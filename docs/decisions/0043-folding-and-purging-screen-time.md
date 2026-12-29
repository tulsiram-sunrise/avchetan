# 0043 — Old screen time is folded into days, and its deleted rows are purged once every device has them

- **Status:** Accepted (decided 2026-12-27, [R46](../open-questions.md#resolved); to be built in [v0.10.2](../roadmap.md#v0102--folding-old-screen-time))
- **Date:** 2026-12-27
- **Builds on:** [ADR-0005](0005-server-cursor-and-tombstones.md) (tombstones, a purge never built), [ADR-0025](0025-server-data-epoch.md), [ADR-0038](0038-screen-time-hourly-buckets.md), [screen time goals §5–6](../product/screen-time-goals.md#5-the-purge-v0102)

## Context
Screen time writes 50 to 150 hourly rows a day per PC, and after a few months only daily totals matter. R34 decided to fold hours older than 90 days into one row per app and day. But deletes are soft: a folded hour stays as a tombstone on the hub and every device, so folding alone adds rows. ADR-0005 planned a purge of tombstones; nothing does it yet.

A purge done wrong brings deleted data back: a device that never heard of a deletion still has the live row, and may send it again.

## Decision

### The purge
- **Scope:** `screen_buckets`, `screen_days` and `focus_blocks` only. This is the one exception to *no hard deletes on synced tables* (non-negotiable rule 3), and it covers only rows already soft-deleted. CLAUDE.md and the reviewer agent say so in the change that builds it.
- **On the hub**, a daily worker removes a tombstone when it is more than **30 days** old and its `server_seq` is at or below the lowest `last_pull_cursor` of all devices not removed, the server's own device included. The cursor counts because a device sends it only after storing everything up to it. The worker runs in `withSyncWrite`, at the hub's start and then daily.
- **A hub without a model** runs no device of its own, and the one it had before would hold the purge back for good without showing in the Devices list. Such a hub marks it removed when it starts; it comes back with a model. (Added 2026-12-29.)
- **A silent device blocks the purge**, with no time limit. The Devices list names it after 90 days.
- **On devices:** a pull's answer gains an optional `purgedBefore`, the instant before which the hub holds no screen time tombstones. It also gains `purgedThrough`, the highest `server_seq` ever purged (added 2026-12-29, for the device that pairs again, below). Both are kept in `server_meta` (migration `pg/0022_screen_time_purge`). The device then removes its own tombstones deleted before it, except those still in its outbox. An older app ignores the field and keeps them.
- **Standalone:** 30 days, with nobody to wait for; the deletions' places in the outbox go too. Only on a device that has never synced. One that was disconnected from its hub keeps its deletions, because it may meet that hub again. (Made precise 2026-12-29.)
- **A removed device that pairs again** may have missed purged deletions. If its cursor is behind the purge (below `purgedThrough`), it pulls everything again, then drops its own screen time rows that the hub didn't send and that aren't waiting in its outbox. It lists the rows the hub has had (`screen_catch_up`, migration `sqlite/0015_screen_catch_up`) and takes each off the list as the hub sends it, so an interrupted download goes on where it stopped and nothing disappears before the end. The same covers a device whose data came from an old backup, and the hub's own device after a time without a model.

### Folding
- **A new synced table `screen_days`** (migrations `sqlite/0016_screen_days` and `pg/0023_screen_days`): `device_id`, `logged_date`, `app`, `app_name`, `project_id`, `context_name`, `tag_paths`, `active_sec`, `evening_sec` (from 23:00), `morning_sec` (before 04:00), `switch_count`, `max_streak_sec` and the sync columns. ID: `derivedId('screen_day', device, date, app in lower case, project or 'none', name if any)`.
- **Only the recording device folds its own days**, oldest first, a few days per run, each day in one transaction: write the day rows, soft-delete and blank the hours, move `screen.folded_until` (a device setting) forward.
- **A day is folded once.** If hourly rows of this device turn up again for a day at or before `screen.folded_until` (an old backup restored on the hub), it deletes them and never adds them again.
- **A fold never wins over a deletion** (added 2026-12-29). Folding changes nothing a person did, so what it writes is stamped one millisecond after the time it came from, not with the clock. If another device deleted those hours before it knew of the fold, its deletion wins over the hours' own markers on the hub, whichever came first; when the recording device pulls it, it deletes the day's row in the same transaction. An hour deleted *before* the fold (time given a project from the phone) is no reason to: the row is stamped after it.
- **A device that syncs folds only within a day of its last pull** (added 2026-12-29). One that was removed may have missed that its old time was deleted, and would send it again as a new row. A device whose hub is gone keeps its hours.
- **Hours recorded after a day was folded** (a wrong clock) are newer than its rows, and are added to them at the next fold. Only older ones are the same time again.
- **Reads go through the repository**, which joins both tables, so callers see one shape: a day's rows, with `hour` null for a folded day.
- **Deleting** a day, a range, an app or everything covers both tables, and `screen_days` rows are blanked and purged the same way.

## Alternatives considered
- **Folding without a purge.** More rows, not fewer. Rejected.
- **Stop waiting for a device after 90 days.** It would need a start-over path for the device that comes back, and a mistake there brings deleted time back. Rejected by the user for waiting and saying so.
- **Purging every synced table.** The same code would do, but a mistake would bring back deleted entries. Screen time makes nearly all the rows. Later, if ever needed.
- **A folded row inside `screen_buckets`** with a special hour. Apps before v0.10.2 check that `hour` is 0 to 23 and would set the row aside. Rejected for a new table.
- **One late number per day**, as R34 said. A night spans two dates, so trends and patterns need the evening and the morning apart. Changed.
- **Folding on the hub.** The hub would change other devices' time, which ADR-0038 rules out, and Standalone has no hub. Rejected.

## Consequences
- **Update order: the hub first, then every device.** A device still on v0.10.1 sees the hours go but not the day rows, so its old days look empty until it is updated.
- Restoring a hub backup made before time was deleted can bring that time back on the hub and devices once its tombstones are purged. Daily backups are kept for 7 days and the purge waits 30, so only a backup you kept yourself can do this; the backup guide says so.
- A change made to screen time on a removed device, such as giving it a project, still waits in its outbox and is sent when it pairs again. If that time was deleted and purged meanwhile, it comes back with the change. Dropping what waits could lose time the hub never had, so it is kept.
- A removed device that pairs again after its hub was also restored from a backup, or pairs with another hub, sends everything it holds, including time deleted while it was away.
- Between another device's deletion and the recording device's next sync, a folded day deleted elsewhere can show again on the hub and other devices; the recording device's sync removes it.
- A device no longer in use never folds; its days stay hourly.
- Nothing is folded before March 2027.
