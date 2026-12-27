# 0041 — App icons are small PNGs in a synced table, saved by the device that has the app

- **Status:** Accepted (decided 2026-12-26, [R45](../open-questions.md#resolved), from [R33](../open-questions.md#resolved); to be built on Day 1 and Days 4–5 of [v0.10.0](../roadmap.md#v0100--the-phones-screen-time))
- **Date:** 2026-12-26
- **Builds on:** [ADR-0038](0038-screen-time-hourly-buckets.md) (screen time syncs as hourly buckets), [phone screen time](../product/phone-screen-time.md#5-app-icons), non-negotiable rules 2, 3, 4, 9 and 10

## Context
From v0.10.0 the phone records its own screen time, and apps show on both apps: the PC's on the phone, the phone's on the PC. Names alone are slow to read in a long list, and R33 decided every app shows its icon. A device can only read the icons of apps installed on it: Windows from a program's file, Android from its package manager. So the phone can't draw *Code.exe*, and the PC can't draw *com.slack*, unless the icon travels.

## Decision
- **A new synced table `app_icons`** in both dialects, migrations `sqlite/0013_app_icons` and `pg/0020_app_icons`, in the parity test:

  | Column | Notes |
  |---|---|
  | `id` | `derivedId('app_icon', app in lower case)` |
  | `app` | The key screen time uses: `Code.exe` on Windows, the package name (`com.slack`) on Android |
  | `png` | The icon as a base64 PNG, **48 × 48 px, at most 8 KB** (checked by Zod on write and in sync) |
  | `content_hash` | A hash of the PNG, so a device writes only when the icon changed |
  | sync columns | `created_at`, `updated_at`, `updated_by_device`, `deleted_at` |

- **The device that has the app writes its icon**, through the repository (rule 2), once and again only when `content_hash` changes. The PC takes it from the program's file while the collector records the app; the phone from Android while it reads usage events. Two PCs with the same program write the same row ID; the newer write wins, and both hold much the same picture.
- **Nobody else changes a row.** Icons are never deleted in normal use; deleting all screen time (Settings) soft-deletes them with the buckets (rule 3), and the tombstone blanks `png`.
- **Readers:** a hook on each app maps `app → data URI`; an app without a row shows a coloured circle with its first letter (the colour from the name, so it's stable).
- **Export** includes the table; backups include it as everything else.

**Settled when built (Day 1, 2026-12-27):** a device replaces an icon only if it saved it itself: with "the newer write wins" alone, two PCs with different versions of a program would replace each other's icon, and sync it, each time they recorded the app. A deleted row blanks `app` and `content_hash` as well as `png`, as deleted screen time does.

## Alternatives considered
- **Each device shows only its own apps' icons.** The phone would show letters for every PC app, the case R33 wanted to fix. Rejected.
- **Fetching icons from the internet** (an app store or icon service by name). Sends your app list out, fails offline, and doesn't cover your own programs. Rejected.
- **Icons in a column of `screen_buckets`.** Repeated in every hour of every day; thousands of copies. Rejected.
- **32 px, as R33 said.** Blurry at the size the phone shows them (about 20 dp, 50+ physical pixels). 48 px stays sharp and is still a few KB. Changed, recorded in R45.
- **Files beside the database instead of a table.** Sync carries rows, not files; a second channel for a few KB each isn't worth it. Rejected.

## Consequences
- **Update order: the hub first.** A hub older than v0.10.0 doesn't know `app_icons`; a device holds those rows back (*1 change waits for your hub*, R40) until the hub is updated. Nothing else is held back.
- Size: a PC uses 30–80 apps over months, a phone a similar number, so a few hundred KB in all, once.
- An app's icon may differ by version or device; the newest write shows everywhere.
