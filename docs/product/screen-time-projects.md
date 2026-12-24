# Screen time: telling projects apart (v0.8.1)

**Status:** released in v0.8.1; planned 2026-12-24 ([R41](../open-questions.md#resolved)), for [v0.8.1](../roadmap.md#v081--telling-projects-apart-in-screen-time), right after [v0.8.0](screen-time.md). Builds on the [window rules](window-context.md#rules) and [screen time's hours](screen-time.md#3-hours-projects-and-focus-blocks).

## Why

Seen in the first days of using v0.8.0:

1. **Assign to project sticks to the whole app.** It makes an app-only rule (*Code.exe → Engineering*), so every VS Code window counts for that project, whichever folder is open. A sharper rule added later (*title contains "client-site"*) doesn't help, because the oldest matching rule with a project wins.
2. **One project spans several apps.** A morning on one project is the editor, a browser with its docs and pull requests, a terminal and a chat. Today each app needs its own rule, and the browser can't have one.
3. **Past time can't be split.** Titles are dropped once matched, so the hours keep only the app. Moving the last 7 days of VS Code moves every folder's time.

## What the PC can see

| App | Title | Signal |
|---|---|---|
| VS Code, Cursor, VSCodium | `main.tsx - avchetan - Visual Studio Code` | the folder or workspace name |
| Visual Studio | `Avchetan - Microsoft Visual Studio` | the solution name |
| JetBrains IDEs, Android Studio | `avchetan – main.kt` | the project name |
| Figma, Photoshop, Blender | the file name | the design file |
| Word, Excel, PowerPoint | the document name | not kept (can be private) |
| Browsers | `PR #176 · avchetan · GitHub` | words only, sometimes |
| Terminal, Explorer, Teams, Slack | a path, a chat or a meeting | weak; these serve whatever you're on |

The model is never asked to sort windows: it would run all day, see every title, and answer differently on different days. Everything below is rules and your own words, so it is instant and predictable.

## 1. The most specific match wins (decided 2026-12-24)

Replaces *the oldest rule with a project wins*, for screen time **and** capture-box entries:

1. A rule with an app **and** a title part.
2. A **recognition word** (§2) or a rule with a title part in any app (`*`). Among these, the longest matching text wins.
3. An app-only rule: now *the default project for this app*.

A tie inside a level falls to the next level, and with nothing left the time has **no project**: Avchetan never guesses. Tags still come from every matching rule. Entries already captured keep what they were given.

## 2. Projects recognise themselves (decided 2026-12-24)

A project's page (both apps) gains **Recognised by**: words that, found in any window's title, give that project, for example *avchetan, avchetan-app*. One word covers the editor's folder, the GitHub tab, the terminal and the design file. They are stored as rules with the app `*` and a title part, in the existing `context_rules` table, so they sync and need no migration; **Settings → Capture box → Window context → Rules** lists them too. A word is matched as text, case ignored, at least 3 characters. A word belongs to one project: saving one another project has is refused (`duplicate_name`), since two projects sharing it would tie and give neither (built on Day 2: `context/recognition-words.ts`, the write `project.setRecognitionWords`).

## 3. A project name for each hour (decided 2026-12-24)

For **editors, IDEs and design tools only**, Avchetan keeps the project part of the title with the hour: the folder, workspace, solution, project or design file name. Never the file being edited, never a browser page, never a document.

- `packages/core/src/screen-time/title-names.ts`: one small parser per known app (the table above, default title formats), each with tests. A title it can't read gives no name. A name is at most 60 characters.
- **Never keep names for these apps** (Settings → Screen time) turns it off per app; the deny-list and ignored apps keep nothing at all, as before.
- `screen_buckets` gains `context_name` (both dialects, a migration each, the parity test; [ADR-0039](../decisions/0039-screen-time-context-names.md), written on Day 3). The bucket's ID adds the name only when there is one, so the rows of v0.8.0 keep their IDs.
- It syncs and is exported like the rest of the bucket. Deleting blanks it with the app and minutes.
- **Update order:** the hub before the PC again. A hub on v0.8.0 drops the new column, so names wouldn't reach the phone.

## 4. Apps that follow your project (decided 2026-12-24)

Browsers, terminals, Explorer, Notepad, Teams and Slack (an editable list, **Settings → Screen time → Apps that follow your project**). When such a window names no project (no rule, no word), a visit of **up to 10 minutes** (5, 10, 15 or 30; or off) counts for the project you were on just before. A longer visit stays wholly *No project*, so an hour of video after coding isn't counted as work. The visit is judged when it ends; until then (10 minutes at most) it waits in memory, carried from one save to the next like focus blocks. A restart forgets a visit that was waiting.

**Built on Day 4** (`screen-time/follow.ts`, settings `screen.follow_apps` and `screen.follow_min`), with two details settled while building:

- **Each window decides for itself:** inside a short visit, a window that names its own project (a GitHub tab with a recognition word) keeps it, and the others borrow the project from before the visit. The property tests found that judging the whole visit at once gave a different answer depending on where a save fell.
- **A visit still going waits in the collector, not in memory:** at a timer save the recorder writes everything before it and acknowledges only that, so the collector hands the visit over again at the next save. Lock, sleep, quit, a pause and a settings change end the visit, so those saves judge it at once; only a crash loses it, as with any unsaved time. What carries over between saves is just the project you were on and whether the last written visit was already too long.

## 5. The card and Assign to project (decided 2026-12-24)

- **Projects first**, each expanding to its apps and, under an app, its names (*VS Code: avchetan 2 h 10 min · client-site 40 min*). **No project** lists its top names and apps.
- **Assign to project** on an app with a name asks: **Only "client-site"** (preselected: adds *client-site* as a recognition word of the project, so it works in every app) or **Any Visual Studio Code window** (the app's default). Without a name it works as in v0.8.0.
- **Move the last 7 days** moves only the time of that name, or of the whole app, matching the choice.
- **Suggestions:** names count too: *3 h in VS Code on "client-site" in the last 7 days, with no project. Link it?* When a name looks like a project's name (the same words, ignoring case, dashes and spaces), the suggestion offers that project directly.

**Built on Day 5:** the card lists names under each app (`ScreenCardApp.names`); `screen.assignName` adds the name as a recognition word (a word another project has is refused, as on Day 2); `screen.moveRecent` and the 7-day count take an optional name; suggestions are per name above 2 hours, then per app for its other time, and hiding a name stores `app|name`. On the phone, Assign shows the choice as a sheet before the project sheet.

## Plan

| Day | What | Where |
|---|---|---|
| 1 | §1 most specific wins, with tests for capture and screen time | `packages/core` |
| 2 | §2 recognition words on project pages | core + both apps |
| 3 | §3 ADR-0039, `context_name`, the title parsers, *Never keep names* | db + core + PC |
| 4 | §4 apps that follow your project, with property tests | core + PC |
| 5 | §5 the card, Assign to project, moving and suggestions | both apps |
| 6 | The guide ([Screen time](../user-guide/screen-time.md), [Privacy](../user-guide/privacy.md), the update order), accessibility, a privacy review | all |
| 7 | Test build and release | all |

## Not planned

Sorting windows with the AI; browser addresses (a page's address is never read); Office document names; reading a program's working folder or command line.
