# 0039 — Screen time keeps a project name per hour from editors, IDEs and design tools

- **Status:** Accepted (decided 2026-12-24, [R41](../open-questions.md#resolved); built on Day 3 of [v0.8.1](../roadmap.md#v081--telling-projects-apart-in-screen-time))
- **Date:** 2026-12-24
- **Builds on:** [ADR-0038](0038-screen-time-hourly-buckets.md) (hourly buckets, no titles), [telling projects apart](../product/screen-time-projects.md#3-a-project-name-for-each-hour-decided-2026-12-24), non-negotiable rules 4, 10 and 11

## Context
v0.8.0 keeps only the app for each hour, never the title ([ADR-0038](0038-screen-time-hourly-buckets.md)). In real use one editor serves several projects, so *VS Code, 3 h* can't be split by folder, a project can't be given its past time, and Assign to project can only take the whole app. The title holds the answer for editors, IDEs and design tools (the folder, the solution, the design file), but a title also names files, pages, chats and documents.

## Decision
- **A new nullable column `screen_buckets.context_name`** (text, at most 60 characters) in both dialects, migrations `sqlite/0011_screen_context_name` and `pg/0018_screen_context_name`. It holds the project part of the title for **known apps only**: VS Code (and Insiders), Cursor, VSCodium, Visual Studio, JetBrains IDEs, Android Studio, Figma, Photoshop and Blender, read in their default title formats by `packages/core/src/screen-time/title-names.ts`. A title a reader can't read gives no name; no other app ever has one.
- **Never the file, a page or a document:** the readers take only the folder, workspace, solution, project or design file name. Browsers, Office, terminals and chats get no name.
- **The bucket's ID adds the name only when there is one**: `derivedId('screen_bucket', device, date, hour, app, project ?? 'none', name in lower case)`. Hours without a name keep the v0.8.0 ID, so existing rows and writes in flight converge.
- **One bucket per app, project and name in each hour.** Readers that add up by app or project are unchanged (they sum the rows).
- **Never keep names for these apps** (Settings → Screen time, a device setting `screen.never_name_apps`) turns the name off per app; the deny-list and ignored apps keep nothing, as before.
- **The name syncs, exports and is deleted like the rest of the bucket**: a deleted bucket blanks `context_name` with the app and minutes (ADR-0038, Day 12). Sync checks it is at most 60 characters.
- **Models:** a name is treated like an app name: only a model on your own computer may see it (ADR-0038's privacy rule). Nothing sends it to a model in v0.8.1 Day 3.
- **Never logged** (rule 11): logs keep counts only.

## Alternatives considered
- **Keeping titles** (or title groups). They name documents, chats and pages, and would sync. Rejected again.
- **The AI naming the project from the title.** It would see every title all day, cost CPU, and answer differently on different days. Rejected (R41).
- **A separate table of names per hour.** One more synced table, joins in every reader, and no gain over a column. Rejected.
- **The name in the ID always** (`none` when absent). Every v0.8.0 bucket would change ID, so writes in flight and old devices would make duplicates. Rejected for adding the name only when present.
- **Reading a program's working folder or command line.** Needs more access to other programs, and differs per app. Not planned.

## Consequences
- **Update order:** the hub before the PC. A hub still on v0.8.0 drops the unknown column when it stores a bucket, so names don't reach the phone until the hub is updated; the PC keeps its own names. A phone on v0.8.0 that moves time to a project makes the target bucket without the name.
- More buckets per hour on a PC that switches folders often: a few more rows a day, still small.
- Title formats change between app versions; a reader that stops matching gives no name, never a wrong one, and is fixed with a test case.
