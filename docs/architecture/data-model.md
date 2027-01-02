# Data Model

Single logical schema implemented twice: SQLite (clients) and Postgres (server). See [conventions/database.md](../conventions/database.md) for rules and [ADR-0007](../decisions/0007-drizzle-dual-dialect-schema.md) for how the two dialects are kept in sync.

## Table classes

| Class | Tables | Synced? |
|---|---|---|
| **Synced entities** | `raw_logs`, `categories`, `projects`, `activities`, `tasks`, `tags`, `entity_tags`, `entities`, `entity_mentions`, `context_rules` | Yes |
| **Client-local** | `sync_outbox`, `sync_set_aside`, `screen_catch_up`, `sync_conflicts`, `sync_state`, `settings`, `llm_runs`, `ask_history`, `usage_counts`, `extraction_corrections`; the search index `search_rows` + `search_index` (FTS5, made by migration and triggers, not in the Drizzle schema: [ADR-0029](../decisions/0029-local-search-index.md)) | No |
| **Server-only** | `devices`, `pairing_codes`, `server_meta`, `recovery_key_copies`, `log_embeddings`, `server_jobs` | No (server) |

## Common sync columns (every synced table)

| Column | Type | Notes |
|---|---|---|
| `id` | text UUID (pg: `uuid`) | PK. UUIDv7 for user-created rows, UUIDv5 for derived rows ([time-and-ids](../conventions/time-and-ids.md)) |
| `created_at` | UTC ISO text (pg: `timestamptz(3)`) | Set once |
| `updated_at` | UTC ISO text (pg: `timestamptz(3)`) | Bumped on every write by the repository (monotonic clock). LWW key |
| `updated_by_device` | text | Device ID of the writer. LWW tiebreaker |
| `deleted_at` | UTC ISO text, nullable | Soft delete / tombstone |
| `server_seq` | pg only: `bigint` | Assigned by server from a global sequence on every applied write; pull cursor |
| `created_on_server_at` | pg only: `timestamptz(3)` | Set on first insert on the server; never synced to clients. Used by fallback grace period |

Foreign keys are **logical** (indexed, not enforced) on synced tables — see [ADR-0011](../decisions/0011-logical-foreign-keys.md).

**No UNIQUE constraints on synced tables** (other than the primary key). Rows arrive through LWW sync and must always be accepted; two devices can legitimately create the same name offline. Natural keys (slugs, paths, names) are kept unique by repositories, and IDs derived from them make concurrent creations converge. Enforced by the schema parity test.

## Entity relationships

```
categories 1───* activities, tasks (tasks optional)
projects 1───* activities *───1 raw_logs 1───* tasks *───1 projects
                    │                │              │
                    └──── entity_tags (polymorphic) ┘──* tags (self-ref parent_id)
                    └──── entity_mentions (polymorphic) ──* entities
context_rules ──(maps app/title patterns)──> projects / tags
routines 1───* routine_days *───0..1 raw_logs (the entry that ticked it)
day_plans 1───* plan_items *───0..1 tasks
```

## Synced tables

### `raw_logs`
The verbatim capture. Content is immutable after insert.

| Column | Type | Notes |
|---|---|---|
| `content` | text, not null | Verbatim user text (or transcript) |
| `captured_at` | UTC ISO, not null | Moment of capture |
| `captured_tz` | text, not null | IANA zone at capture, e.g. `Asia/Kolkata` — used to resolve "yesterday", "Friday" |
| `source` | enum | `desktop_text`, `desktop_voice`, `mobile_text`, `mobile_voice`, `mobile_widget`, `mobile_share` (Share to Avchetan, from v0.6.0), `system` |
| `context` | JSON, default `{}` | `{ app?, app_name?, window_title?, url?, clipboard?, clipboard_cut?, rule_matches? }` (Phase 6, [window context](../product/window-context.md#what-is-recorded), [clipboard snap](../product/clipboard-snap.md#what-is-recorded)) |
| `privacy` | enum, default `normal` | `normal`, `local_only` (Phase 7) |
| `status` | enum | `pending_llm`, `processed`, `error`, `skipped` (`skipped` = local_only with no local model, or user opted out) |
| `origin_device_id` | text, not null | Device that captured it |
| `processing_attempts` | int, default 0 | Incremented per extraction attempt |
| `processing_lease_owner` | text, nullable | Device ID or `server` |
| `processing_lease_until` | UTC ISO, nullable | Lease expiry |
| `next_attempt_at` | UTC ISO, nullable | Backoff: earliest time the next attempt may run |
| `processed_by` | text, nullable | Device ID or `server` |
| `processed_at` | UTC ISO, nullable | |
| `extraction_model` | text, nullable | `provider:model` used, or `shortcut:<recipe id>` when a [capture shortcut](../product/teach-avchetan.md#2-capture-shortcuts) filled the entry in |
| `extraction_version` | int, nullable | Prompt/schema version used (re-extraction on upgrade is possible) |
| `last_error` | text, nullable | Short error code + message (no content) |
| `example_forgotten_at` | UTC ISO, nullable | The user chose **Forget** for this entry as a correction example ([ADR-0027](../decisions/0027-corrections-from-synced-edits.md)) |

Indexes: `(status, captured_at)`, `(captured_at)`, `(updated_at)`.

### `categories`
Primary classification of activities (and optionally tasks). Determined by the LLM and/or defined by the user ([ADR-0015](../decisions/0015-dynamic-categories.md)).

| Column | Type | Notes |
|---|---|---|
| `name` | text, not null | Display name ("Meditation") |
| `slug` | text, not null | Normalized kebab-case; kept unique by the repository (no DB constraint); ID = `derivedId('category', slug)` at creation |
| `description` | text, nullable | One line sent to the LLM to guide classification (LLM writes it for categories it creates) |
| `color` / `icon` | text, nullable | UI |
| `origin` | enum | `seed`, `user`, `llm` |
| `needs_review` | bool | LLM-created and not yet confirmed by the user |
| `merged_into_id` | UUID, nullable | Set when merged; readers follow it |
| `archived_at` | UTC ISO, nullable | Archived categories aren't offered to the LLM |

Seeds (created on first run on every device; same derived IDs everywhere): `workout`, `work`, `diet`, `health`, `reflection`, `other`. Seeds can be renamed/archived but not deleted; `other` (fallback) and `reflection` (daily brief, weekly review) are required.

### `projects`
| Column | Type | Notes |
|---|---|---|
| `name` | text, not null | Kept unique (case-insensitive) by the repository (no DB constraint) |
| `slug` | text, not null | kebab-case; ID = `derivedId('project', slug)` at creation, so the same project created offline on two devices converges |
| `description` | text, nullable | Scope hint — sent to the LLM to help assignment |
| `color` | text, nullable | `#RRGGBB` |
| `archived_at` | UTC ISO, nullable | Archived projects aren't offered to the LLM |

### `activities`
| Column | Type | Notes |
|---|---|---|
| `raw_log_id` | UUID, nullable | Source raw log (null for manual/system rows) |
| `project_id` | UUID, nullable | |
| `category_id` | UUID, not null | → `categories`; `other` when nothing fits |
| `title` | text, not null | Concise standardized title ("Push day workout") |
| `notes` | text, nullable | Qualitative details the metrics can't hold |
| `metrics` | JSON, default `{}` | Keys from the [metric key registry](#metric-key-registry) |
| `logged_date` | `YYYY-MM-DD`, not null | Local date the activity applies to ("yesterday I ran" → yesterday) |
| `occurred_at` | UTC ISO, nullable | When known precisely |
| `origin` | enum | `extraction`, `user`, `system` (daily brief, weekly review) |
| `is_user_edited` | bool, default false | Re-extraction never overwrites edited rows. Also set on an extracted row the user deleted, so it is a correction ([ADR-0027](../decisions/0027-corrections-from-synced-edits.md)) |
| `ordinal` | int | Position in the extraction output (part of derived ID) |

Indexes: `(logged_date)`, `(category_id, logged_date)`, `(raw_log_id)`, `(project_id)`.

### `tasks`
| Column | Type | Notes |
|---|---|---|
| `raw_log_id` | UUID, nullable | |
| `project_id` | UUID, nullable | |
| `category_id` | UUID, nullable | Optional classification |
| `title` | text, not null | Verb-first ("Send schema design to Rahul") |
| `notes` | text, nullable | |
| `due_date` | `YYYY-MM-DD`, nullable | Local date |
| `completed_at` | UTC ISO, nullable | Replaces the spec's `is_completed` boolean (completion time is useful; `is_completed` = `completed_at IS NOT NULL`) |
| `origin` | enum | `extraction`, `user`, `system` |
| `is_user_edited` | bool | As for activities, except that changing only `due_date` (moving the task) doesn't set it |
| `ordinal` | int | |
| `completion_note` | text, nullable | How it went, given when it was marked done ([finishing a task](../product/tasks-routines-reminders.md#1-finishing-a-task)). Cleared when the task is reopened or cancelled |
| `progress_pct` | int, nullable | Partly done, 1–99 (`invalid_progress` otherwise). The task stays open; reopening keeps it |
| `cancelled_at` | UTC ISO, nullable | Cancelled: not done and never counted as missed. A task is **open** when both `completed_at` and `cancelled_at` are null; marking it done clears `cancelled_at` and cancelling clears `completed_at` |
| `routine_id` | UUID, nullable | A repeating task: its rule, a `routines` row of kind `task`. Finishing or cancelling makes the next occurrence with ID `derivedId('repeat_task', routine_id, date)`, never dated before today ([tasks-routines-reminders §6](../product/tasks-routines-reminders.md#6-repeating-tasks)) |
| `routine_date` | `YYYY-MM-DD`, nullable | The occurrence the task stands for. Moving the task changes `due_date`, never this, so the rule is kept |
| `remind_at` | UTC instant, nullable | When to remind ([§7](../product/tasks-routines-reminders.md#7-reminders)). Moving the task moves it by the same days; a repeating task's next occurrence gets the same time of day. Which devices ring is a local setting, not stored here |

Indexes: `(completed_at, due_date)`, `(raw_log_id)`.

The last three columns were added in v0.5.0. A row pushed by an older app, which doesn't send them, reads them as null.

### `tags`
| Column | Type | Notes |
|---|---|---|
| `name` | text, not null | Normalized leaf name, lowercase kebab (`shoulder-pain`) |
| `path` | text, not null | Full path (`health/injuries/shoulder-pain`); kept unique by the repository (no DB constraint) |
| `parent_id` | UUID, nullable | |
| `color` | text, nullable | |
| `merged_into_id` | UUID, nullable | Set when merged; readers follow it |
| `makes_private` | boolean, default false | Entries with this tag, or one under it, are private at capture ([private entries](../product/private-entries.md#private-tags)) |

Tag IDs are derived from the path (`derivedId('tag', path)`) so two devices creating `#running` offline converge on one row.

### `entity_tags` (polymorphic join)
| Column | Type | Notes |
|---|---|---|
| `tag_id` | UUID | |
| `target_type` | enum | `raw_log`, `activity`, `task` |
| `target_id` | UUID | |
| `is_inferred` | bool | `false` = user typed `#tag`; `true` = LLM |
| `confidence` | real, nullable | LLM self-reported 0–1, informational |

ID = `derivedId('entity_tag', tag_id, target_type, target_id)`. Gains the common sync columns (the original spec omitted `updated_at`, which made it unsyncable).

### `entities` (knowledge graph — tables Phase 1, extraction Phase 3, queries Phase 7)
| Column | Type | Notes |
|---|---|---|
| `kind` | enum | `person`, `place`, `organization`, `project_ref`, `exercise`, `food` |
| `name` | text | Display name |
| `normalized_name` | text | lowercase, trimmed, diacritics stripped; kept unique per kind by the repository (no DB constraint) |
| `aliases` | JSON array | Other spellings seen |
| `needs_review` | bool | Ambiguous auto-created entity |

ID = `derivedId('entity', kind, normalized_name)` when created. A rename changes `name` and `normalized_name` and keeps the old name in `aliases`, so the ID no longer matches the name. Lookups go by `normalized_name` and aliases, never by recomputing the ID ([people and promises](../product/people-and-promises.md#data-packagesdb)).

### `entity_mentions`
| Column | Type | Notes |
|---|---|---|
| `entity_id` | UUID | |
| `target_type` | enum | `raw_log`, `activity`, `task` |
| `target_id` | UUID | |
| `role` | enum | `with`, `about`, `at`, `owed_to` (a task done for that person: you owe them), `owed_by` (that person said they would do it: you are waiting on them) |

ID = `derivedId('mention', entity_id, target_type, target_id, role)`.

### `context_rules` (Phase 6)
| Column | Type | Notes |
|---|---|---|
| `app_pattern` | text | Glob on process name (`Code.exe`), case-insensitive |
| `title_pattern` | text, nullable | Text the title must contain (case-insensitive), or a regex between slashes (`/…/`) with optional named group `project` ([window context](../product/window-context.md#rules)) |
| `project_id` | UUID, nullable | |
| `tag_paths` | JSON array | |
| `enabled` | bool | |

### `routines` (v0.5.0)
A regular schedule or chore ([tasks, routines and reminders §3](../product/tasks-routines-reminders.md#3-routines), [ADR-0031](../decisions/0031-routine-days-derived-rows.md)).

| Column | Type | Notes |
|---|---|---|
| `title` | text | |
| `kind` | enum | `assumed` (counted as happening unless an entry says otherwise: sleep, work hours), `confirm` (a chore you tick), `task` (a repeating task; its days are tasks, from Day 8) |
| `repeat_rule` | JSON | A repeat rule ([ADR-0030](../decisions/0030-repeat-rules-json-own-engine.md)), checked with `repeatRuleSchema` by the repository and in sync payloads |
| `window_start` / `window_end` | text, nullable | Local `HH:MM`, both or neither; the end may be past midnight (22:30–06:00) |
| `category_id` / `tag_id` | UUID, nullable | |
| `paused_at` | UTC ISO, nullable | Paused: no new days are made |
| `holds_tasks` | bool, nullable | *Tasks can go here* for the day planner (v0.12.0, [ADR-0046](../decisions/0046-day-plans-synced-tables.md)). Null is the default: on for the *Work hours* starter, off for the rest. A push without it, from an older app, keeps the stored value |

A starter routine's ID = `derivedId('routine', 'starter', key)`; others use `newId()`.

### `routine_days` (v0.5.0)
One day of an `assumed` or `confirm` routine.

| Column | Type | Notes |
|---|---|---|
| `routine_id` | UUID | |
| `scheduled_date` | local date | |
| `status` | enum | `open` (not ticked; for an assumed routine, taken as happening), `done`, `skipped` |
| `status_at` | UTC ISO, nullable | When it was ticked or skipped |
| `raw_log_id` | UUID, nullable | The entry that ticked it or said it didn't happen (Day 7) |

ID = `derivedId('routine_day', routine_id, scheduled_date)`. Made only on the day itself (`ensureDays`), never for the past. A newly made day's `created_at` and `updated_at` are midnight UTC at the start of the day before, so any tick wins over another device making the same day later ([ADR-0031](../decisions/0031-routine-days-derived-rows.md)). Days are never deleted.

### `screen_buckets` (v0.8.0)
One device's time in one app, for one project, in one local hour ([ADR-0038](../decisions/0038-screen-time-hourly-buckets.md), [screen time](../product/screen-time.md#5-data-model)).

| Column | Type | Notes |
|---|---|---|
| `device_id` | text | The recording device |
| `logged_date`, `hour` | local date, int | Hour 0–23 |
| `app`, `app_name` | text | `Code.exe`, *Visual Studio Code* |
| `project_id` | UUID, nullable | From rules when recorded |
| `context_name` | text, nullable | The folder, solution or design file an editor's, IDE's or design tool's title named, at most 60 characters ([ADR-0039](../decisions/0039-screen-time-context-names.md)); null for other apps |
| `tag_paths` | JSON array | From rules when recorded |
| `active_sec`, `switch_count`, `max_streak_sec` | int | Seconds in front, visits of 15 s or more, the longest visit |

ID = `derivedId('screen_bucket', device_id, logged_date, hour, app in lower case, project_id ?? 'none')`, with `context_name` in lower case added last only when there is one (so rows without a name keep their v0.8.0 IDs). A write **adds** to `active_sec` and `switch_count` and keeps the larger `max_streak_sec`; it never writes a total. Only the recording device adds time; a write to a deleted bucket starts it again.

After 90 days the recording device folds its hours into `screen_days`.

### `screen_days` (v0.10.2)
One device's time in one app, for one project and name, on a day more than 90 days ago: its hours folded into one row ([ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)). Readers get both tables from the repository (`listBuckets`, `dailyTotals`, `projectSeconds`), a folded row with `hour` null.

| Column | Type | Notes |
|---|---|---|
| `device_id`, `logged_date`, `app`, `app_name`, `project_id`, `context_name`, `tag_paths` | | As in `screen_buckets` |
| `active_sec`, `switch_count` | int | The hours' sums |
| `evening_sec`, `morning_sec` | int | Of `active_sec`: from 23:00, and before 04:00 (the night before's late time) |
| `max_streak_sec` | int | The hours' longest |

ID = `derivedId('screen_day', device_id, logged_date, app in lower case, project_id ?? 'none')`, with `context_name` in lower case added last when there is one. Only the recording device writes them, once per day. Its `updated_at` is one millisecond after the newest hour in it, not the time of folding, so a deletion made on another device always wins.

### `focus_blocks` (v0.8.0)
`device_id`, `logged_date` (the start's), `started_at`, `ended_at`, `active_sec`, `project_id` (nullable), `app` (nullable: the main app when there is no project), `activity_id` (nullable, set by **Log as activity**). ID = `derivedId('focus_block', device_id, started_at)`. Saving it again only makes it longer; a deleted one stays deleted.

### `screen_ignored_apps` (v0.8.0)
`app`, `app_name`. ID = `derivedId('screen_ignored_app', app in lower case)`. Taking an app off the list soft-deletes the row; adding it back brings the same row back.

### `preferences` (v0.9.0)
`key`, `value` (JSON, at most 4,096 characters). Choices that follow you to every device ([ADR-0040](../decisions/0040-themes-as-tokens-and-synced-preferences.md)); v0.9.0 has `appearance.theme`. ID = `derivedId('preference', key)`, so every device writes the same row and the last change wins. Sync checks only the key's form and the size; each key's own schema reads the value, so a value from a newer device passes on and reads as the default here.

### `app_icons` (v0.10.0)
Each app's icon, so every device can draw every app ([ADR-0041](../decisions/0041-app-icons-synced-table.md)).

| Column | Type | Notes |
|---|---|---|
| `app` | text | As screen time names it: `Code.exe`, or an Android package name (`com.slack`) |
| `png` | text | Base64 PNG, 48 × 48 px, at most 8 KB, checked by the repository and in sync |
| `content_hash` | text | `derivedId('app_icon_png', png)`, so an unchanged icon isn't written again |

ID = `derivedId('app_icon', app in lower case)`. A device saves the icons of its own apps, and replaces an icon only if it was the one that saved it, so two PCs with different versions of a program don't take turns. Deleting all screen time (*Everything*) deletes the icons too; a deleted row keeps no app, picture or hash, and the icon is saved again when the app is next recorded.

### `screen_goals` (v0.10.1)
What you want from your screen time, for each calendar day ([ADR-0042](../decisions/0042-screen-goals-synced-table.md)). Progress is worked out from the day's buckets (`screenGoalProgress` in core), never stored.

| Column | Type | Notes |
|---|---|---|
| `subject` | text | `app`, `project` or `total` |
| `app`, `app_name` | text? | For `app`: as screen time names it, and what it is called |
| `project_id` | uuid? | For `project` |
| `devices` | text | `all`, `pc` or `phone`; only a `total` may be other than `all` |
| `direction` | text | `at_most` or `at_least` |
| `minutes` | int | 1 to 1,440 |
| `on_card`, `on_widget`, `notify` | bool | Where it shows, and whether it notifies; on, on and off when made |

ID = `derivedId('screen_goal', subject, app in lower case or project_id or devices, direction)`, so the same goal made on two devices is one row. *Ignore app* deletes the app's goals.

### `recipes` (v0.11.0)
Commands and capture shortcuts the user taught ([ADR-0044](../decisions/0044-taught-recipes-synced-table.md)). Checked data, never code.

| Column | Type | Notes |
|---|---|---|
| `kind` | text | `command` or `shortcut` |
| `name` | text | One word in lower case, 2 to 24 letters, digits or dashes |
| `body` | JSON | A command's steps or a shortcut's values, at most 4,096 characters; the shapes are in `packages/shared/src/recipe.ts` |
| `enabled` | bool | On when made |

ID = `derivedId('recipe', kind, name)`, so the same name taught on two devices is one row and the last change wins. Sync checks only that the body is a small object; `readRecipe` checks what it holds before it runs and gives nothing for a kind, step or field this version doesn't know.

### `day_plans` (v0.12.0)
The plan for one date ([day planner](../product/day-planner.md), [ADR-0046](../decisions/0046-day-plans-synced-tables.md)).

| Column | Type | Notes |
|---|---|---|
| `plan_date` | local date | The day the plan starts |
| `free_hours` | JSON | `[{from, to}]` in minutes from that day's midnight, read with `readFreeHours` |
| `notify` | bool | *Notify me at each start*; off when made |

ID = `derivedId('day_plan', plan_date)`, so a day planned on two devices is one plan.

### `plan_items` (v0.12.0)

| Column | Type | Notes |
|---|---|---|
| `plan_id` | UUID | |
| `task_id` | UUID, nullable | Its task. The title and done state are read from the task, never copied |
| `title` | text, nullable | Only without a task |
| `kind` | enum | `work`, `break` |
| `start_min` / `length_min` | int | Minutes from the plan day's midnight, by the clock on the wall; the item ends by 2160 (12:00 the next day) |
| `fixed` | bool | The user set the time |
| `length_source` | enum | `given`, `usual`, `ai`, `default`; all but `given` are guesses |
| `part` | enum, nullable | `morning`, `afternoon`, `evening`: the part of the day asked for, kept when replanning |
| `done_at` | UTC ISO, nullable | Only without a task |
| `actual_min` | int, nullable | How long it took, only when the user corrected it |

IDs use `newId()`. An item whose task is cancelled or deleted isn't shown.

## Client-local tables

| Table | Columns | Purpose |
|---|---|---|
| `sync_outbox` | `table_name`, `record_id` (PK pair), `enqueued_at`, `attempts`, `last_error`, `by_user` | Pointer to changed records; payload read at push time. Coalesces repeated edits ([sync-protocol](sync-protocol.md#outbox)). `by_user`: the waiting change includes a hand edit ([ADR-0034](../decisions/0034-two-device-edits-keep-the-loser.md)) |
| `sync_conflicts` | `table_name`, `record_id` (PK pair), `lost_row` (JSON), `detected_at` | A hand edit that lost to another device's, shown as *Changed on two devices* until the person picks one; `table_name = 'entry_edits'` holds an entry whose words were edited on two devices (keyed by the entry both replaced, `lost_row` = both entry IDs) ([ADR-0034](../decisions/0034-two-device-edits-keep-the-loser.md#addendum-2026-11-25-an-entrys-words)) |
| `sync_set_aside` | `table_name`, `record_id` (PK pair), `row` (JSON), `set_aside_at` | Pulled rows this app couldn't read, tried again on every sync ([ADR-0032](../decisions/0032-sync-tolerates-unknown-values.md)) |
| `screen_catch_up` | `table_name`, `record_id` (PK pair) | On a device that missed purged deletions: its screen time the hub has had, each row taken off as a pull of everything brings it. What is left at the end was deleted, and goes ([ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)) |
| `sync_state` | `key` PK, `value` | `device_id`, `clock_last`, `pull_cursor`, `last_push_at`, `last_pull_at`, `status`; the server it follows: `server_id`, `expected_server_id`, `hub_public_key`, `hub_version`, `data_epoch`, `recovery_recipient`, `learned_urls`; `pulled_columns`, `refill_cursor` (a pull again after a newer app added columns); `screen_purged_before`, `screen_purged_through` (the purge of deleted screen time, [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)) |
| `settings` | `key` PK, `value` JSON | Non-secret settings (model slots, hotkeys, server URL). Secrets are in the keychain. Each setting is declared once with `defineSetting(key, schema, default)` (`@avchetan/db/sqlite`), and read and written only through it: a value its schema doesn't read gives the default (logged by key), a value it doesn't take is refused. Settings that fall back field by field use `defineSettingGroup` |
| `llm_runs` | `id`, `raw_log_id?`, `purpose`, `provider`, `model`, `latency_ms`, `input_tokens`, `output_tokens`, `ok`, `error_code`, `created_at` | Local audit/cost view; no prompt content |
| `ask_history` | `id`, `question`, `answer`, `cited_ids`, `created_at` | Local only by design |
| `usage_counts` | `day`, `name` (PK pair), `count` | *What you use* ([spec](../product/simpler-v0.13.0.md#9-what-you-use)): how often a page was opened or a command used that day. `name` is `page:<id>` or `command:<name>` from the fixed list in `packages/core/src/usage/names.ts` (a taught command is `command:taught`), never words, titles or apps. Kept for 90 days; never synced, sent, logged or exported |
| `extraction_corrections` | `id`, `raw_log_id`, `target_type` (`activity`/`task`), `target_id`, `field`, `before`, `after`, `created_at` | Field-by-field record of each hand edit or delete of an extracted row, for export and for writing synthetic fixtures. Never sent to a model; prompt examples come from synced rows ([ADR-0027](../decisions/0027-corrections-from-synced-edits.md)) |

## Server-only tables

| Table | Purpose |
|---|---|
| `devices` | `id`, `name`, `platform` (`windows`, `android`, …), `extraction_mode` (`self` \| `delegate` — see [deployment-modes](deployment-modes.md#llm-work-for-the-phone-delegate-to-hub)), `created_at`, `last_seen_at`, `last_pull_cursor`, `time_zone` and `brief_time` (nullable, for the [daily brief](../product/daily-brief.md) fallback, Phase 6), `public_key` (the device's X25519 key from pairing, [ADR-0035](../decisions/0035-protocol-2-encrypted-envelope.md); null for a device that registered with protocol 1 and hasn't paired again), `removed_at` (removed from the devices list, [security spec §5](../product/security-v0.6.0.md#5-the-devices-list)) |
| `pairing_codes` | `code_hash` (SHA-256 of a one-time code; the code itself is never stored), `created_by_device` (the paired PC that made it), `created_at`, `expires_at` (10 minutes later), `used_at`, `used_by_device`, `sealed_recovery_key` (the recovery key sealed with the code's one-time transfer key, handed out once, [ADR-0036](../decisions/0036-recovery-key-age-identity.md)). Codes that can't be used any more are deleted when the next one is made; unused ones are deleted when a new recovery key is made ([security spec §2](../product/security-v0.6.0.md#2-a-key-for-each-device)) |
| `server_meta` | `server_id` (stable identity returned by `/v2/health`, used for pairing), `sync_token_hash` (when the token is generated by the server, ADR-0017; from v0.6.0 the setup secret a first PC pairs with), `hub_public_key` (the hub's X25519 public key, so a start with another key is logged; the private key is never in the database), `recovery_recipient` (the recovery key's public half, [ADR-0036](../decisions/0036-recovery-key-age-identity.md)), `data_epoch` (new when the hub's data was restored or moved in, [ADR-0025](../decisions/0025-server-data-epoch.md)), `screen_purged_before` and `screen_purged_through` (how far deleted screen time has been purged, [ADR-0043](../decisions/0043-folding-and-purging-screen-time.md)), `created_at` |
| `recovery_key_copies` | `device_id` PK, `copy` (a new recovery key sealed to that device's own key; the hub can't open it), `recipient` (the new key's public half), `created_at`. Written when a paired PC makes a new recovery key, all at once; deleted when the device says it took its copy, is removed, or pairs again with another key. v0.7.0, [ADR-0037](../decisions/0037-making-a-new-recovery-key.md) |
| `log_embeddings` | `raw_log_id` PK, `model` (`provider:model`), `dims`, `content_hash`, `embedding vector` (no fixed length), `created_at`, `updated_at`. The server builds a partial HNSW cosine index per length in use ([retrieval](retrieval.md#where-it-sits)). Added in Phase 5 |
| `server_jobs` | Simple job log for workers: `kind`, `target_id`, `status`, `attempts`, `run_after`, `last_error`, `created_at`, `updated_at` |

## Metric key registry

`metrics` is open JSON, but keys **must** come from this registry when one fits (the extraction prompt includes it; the normalizer maps synonyms like `minutes`→`duration_min`). Unknown keys are allowed, snake_case with a unit suffix when numeric. The registry lives in `packages/db/src/metrics/metric-keys.ts` and this table is its documentation. The repository normalizes numbers edited by hand the same way (`activities.editByUser`).

| Key | Type | Unit / range | Aggregate | Example source |
|---|---|---|---|---|
| `duration_min` | number | minutes | sum | "45 min workout" |
| `distance_km` | number | km | sum | "ran 5k" |
| `pace_min_per_km` | number | min/km | average | |
| `steps` | int | | sum | |
| `exercises` | array | `[{name, sets?, reps?, weight_kg?, duration_min?}]` | | "bench 80kg 3x5" |
| `rpe` | number | 1–10 | average | "felt like an 8" |
| `heart_rate_avg_bpm` | int | bpm | average | |
| `calories_kcal` | number | kcal | sum | |
| `protein_g` / `carbs_g` / `fat_g` | number | grams | sum | |
| `water_ml` | number | ml | sum | |
| `meal` | enum | `breakfast`, `lunch`, `dinner`, `snack` | | |
| `sleep_event` | enum | `bed`, `wake` (set by code from the model's `sleep` field; not shown) | | "woke up at 6:10" |
| `sleep_h` | number | hours | average | "slept 7 h", or a bed paired with the wake-up after it ([§9](../product/tasks-routines-reminders.md#9-sleep-hours)) |
| `sleep_quality` | int | 1–5 | average | |
| `energy` | int | 1–5 | average | "low energy" → 2 |
| `mood` | int | 1–5 | average | |
| `stress` | int | 1–5 | average | |
| `pain` | int | 0–10 | average | |
| `body_part` | string / string[] | normalized (`shoulder-right`) | | |
| `deep_work_min` | number | minutes | sum | |
| `interruptions` | int | | sum | |
| `weight_body_kg` | number | kg | average | |
| `spent` | number | money in the person's own currency (never converted; one currency per setup) | sum | "paid ₹500", "Rs. 3,600" |
| `kind` | string | system rows: `daily_brief`, `weekly_review` (with `week`, the Monday it starts, [weekly review](../product/weekly-review.md)) | | |

**Aggregate** (`aggregate` in the registry) says how a period's values combine on trends and tag pages: amounts are summed, levels and readings averaged. Unknown numeric keys are summed.

Units are always metric in storage; the normalizer converts (lb→kg, mi→km). Display units are a UI setting.
