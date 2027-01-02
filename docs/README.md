# Avchetan — Documentation

All project documentation lives in this directory. The root [CLAUDE.md](../CLAUDE.md) holds only the highest-priority rules; everything else is here. This folder is also the source of the public documentation site (VitePress on GitHub Pages, [ADR-0018](decisions/0018-open-source-agpl-github.md)), so write for a public audience and use made-up examples only.

The project started from an original discussion and first specification that are kept privately by the author (local `original-docs/`, git-ignored, not part of the repository). `docs/` is self-contained and authoritative; where it departs from that material, the reason is recorded in an ADR.

## Reading order for a new contributor / coding agent

1. [product/vision.md](product/vision.md) — what we're building and why
2. [architecture/overview.md](architecture/overview.md) — topology, packages, data flow
3. [roadmap.md](roadmap.md) — phases, current phase, acceptance criteria
4. The architecture doc for your area + [conventions/](conventions/) + relevant [patterns/](patterns/)

## Map

### Product
| Doc | Contents |
|---|---|
| [product/vision.md](product/vision.md) | Vision, principles, non-goals |
| [product/features.md](product/features.md) | Feature catalogue by phase, user flows |
| [product/advancements.md](product/advancements.md) | Advanced capabilities (context awareness, daily brief, command dock, voice, knowledge graph, …) |
| [product/days-view.md](product/days-view.md) | The Days view: week strip, month calendar, one day's entries and tasks |
| [product/daily-brief.md](product/daily-brief.md) | The daily brief: what it says, who makes it and when, reminders |
| [product/correction-feedback.md](product/correction-feedback.md) | Correction feedback: how your fixes become examples for the model, and how to forget them |
| [product/command-mode.md](product/command-mode.md) | Command mode: `/` commands in the desktop capture box, undo, and AI readings that teach aliases |
| [product/android-widget.md](product/android-widget.md) | Android widget: the home-screen quick-capture bar |
| [product/window-context.md](product/window-context.md) | Window context: the app and title noted at capture on the PC, rules, deny-list, pause |
| [product/private-entries.md](product/private-entries.md) | Private entries: `!private` and private tags read only by a local AI, waiting without one, lock and Make private / normal |
| [product/voice-capture.md](product/voice-capture.md) | Voice capture: hold the shortcut or tap a mic; offline Whisper on the PC, Android's on-device recognizer on the phone |
| [product/weekly-review.md](product/weekly-review.md) | Weekly review: a Your week card on Sunday with totals, a comparison with recent weeks, and 3 to 5 patterns the app counted and the AI phrased |
| [product/app-lock.md](product/app-lock.md) | App lock: unlock with fingerprint, face or the device PIN (Windows Hello on the PC); reading is locked, capture stays open |
| [product/hub-only.md](product/hub-only.md) | Hub-only PC (draft plan, not decided): an always-on PC that runs only the hub, so phones sync while the main PC is off |
| [product/people-and-promises.md](product/people-and-promises.md) | People and promises: a People page with last seen, *You owe* and *Waiting on*; rename and merge; Ask tools `query_entities` and `query_commitments` |
| [product/clipboard-snap.md](product/clipboard-snap.md) | Clipboard snap: a second shortcut attaches the clipboard text (4 KB) to an entry on the PC |
| [product/finding-and-using-data.md](product/finding-and-using-data.md) | Finding and using your data (v0.4.0): plain search, tag and project pages, editing numbers, trends, the hub-unreachable warning |
| [product/capture-box-redesign.md](product/capture-box-redesign.md) | Capture box redesign (v0.4.0): a keyboard that always works, fuzzy commands, a floating search-bar look, mode badge, live hints, status line |
| [product/tasks-routines-reminders.md](product/tasks-routines-reminders.md) | Tasks, routines and reminders (v0.5.0): finishing a task (note, partly done, move, cancel), routines and chores, repeat rules, reminders, sleep hours, the brief's Went well / Needs attention |
| [product/security-v0.6.0.md](product/security-v0.6.0.md) | Security (v0.6.0): encrypted hub traffic, a key for each device and the Devices list, the recovery key, encrypted backups and exports, backups to a folder you choose, the PC's database encrypted |
| [product/answers-v0.7.0.md](product/answers-v0.7.0.md) | Faster and clearer answers (v0.7.0): making a new recovery key, faster Ask, "You wrote" apart from "It looks like", the server device's copy on disk |
| [product/screen-time.md](product/screen-time.md) | Screen time (v0.8.0): what the PC records and when, hourly buckets and focus blocks, the Screen time card, what models see, trends and patterns, the phone's time-zone setting |
| [product/screen-time-projects.md](product/screen-time-projects.md) | Screen time (v0.8.1): telling projects apart: the most specific match wins, recognition words, a project name per hour from editors and design tools, apps that follow your project, Assign to project |
| [product/phone-screen-time.md](product/phone-screen-time.md) | The phone's screen time (v0.10.0): recording from Android's usage events, both devices on the card, projects for phone apps, app icons, the Screen time widget, "New version available" |
| [product/screen-time-goals.md](product/screen-time-goals.md) | Screen time goals and soft limits, unlogged time in the brief, help with browser time, Find my PC over Bluetooth (v0.10.1); folding old hours and the purge (v0.10.2) |
| [product/teach-avchetan.md](product/teach-avchetan.md) | Teach Avchetan (v0.11.0): your own commands and capture shortcuts, described in plain words and run without a model |
| [product/more-search.md](product/more-search.md) | Search in the phone's More tab (v0.11.1): finds pages and the settings inside them |
| [product/hub-encryption.md](product/hub-encryption.md) | The hub's data encrypted on disk (v0.11.1): the key, switching an existing hub, Docker, the security review |
| [product/day-planner.md](product/day-planner.md) | Day planner (v0.12.0, released): a timetable from the work and free time you give, or a regular schedule |
| [product/new-look.md](product/new-look.md) | New look (v0.9.0, v0.9.1): six themes and four layouts on both apps, Appearance settings, regrouped menus, `/open`, choosing a look in setup, your own colours and the extras |
| [product/feature-audit-2026-11.md](product/feature-audit-2026-11.md) | Feature audit (November 2026, for discussion): what was tested, bugs found, gaps and ideas |
| [product/simpler-avchetan.md](product/simpler-avchetan.md) | A simpler Avchetan (January 2027, decided; v0.13.0): fewer pages and names, safe buttons, what to build next and what to leave out |
| [product/simpler-v0.13.0.md](product/simpler-v0.13.0.md) | Simpler (v0.13.0), planned: five menu items, Needs you, Today's new order, names, six Settings tabs, a shorter setup |
| [product/glossary.md](product/glossary.md) | Shared vocabulary |

### Architecture
| Doc | Contents |
|---|---|
| [architecture/overview.md](architecture/overview.md) | System topology, monorepo, dependency rules, runtime responsibilities |
| [architecture/data-model.md](architecture/data-model.md) | All tables, columns, enums, metric key registry |
| [architecture/sync-protocol.md](architecture/sync-protocol.md) | Outbox, push/pull, LWW, cursors, soft deletes |
| [architecture/extraction-pipeline.md](architecture/extraction-pipeline.md) | Capture → extraction → structured rows; device-first + server fallback |
| [architecture/llm-engine.md](architecture/llm-engine.md) | Providers, model slots, schemas, prompts, analysis tools |
| [architecture/retrieval.md](architecture/retrieval.md) | Hybrid SQL + vector retrieval, Ask mode |
| [architecture/desktop.md](architecture/desktop.md) | Tauri dock: windows, hotkeys, tray, Rust/JS split |
| [architecture/mobile.md](architecture/mobile.md) | Expo Android app |
| [architecture/server.md](architecture/server.md) | Hono server, endpoints, workers, deployment |
| [architecture/deployment-modes.md](architecture/deployment-modes.md) | Standalone · Home Hub (own PC + Ollama, no paid server) · Cloud; pairing, delegate mode |

### Conventions
[code-style](conventions/code-style.md) · [naming](conventions/naming.md) · [database](conventions/database.md) · [time-and-ids](conventions/time-and-ids.md) · [api](conventions/api.md) · [errors-and-logging](conventions/errors-and-logging.md) · [testing](conventions/testing.md) · [ui](conventions/ui.md) · [security-and-privacy](conventions/security-and-privacy.md) · [git](conventions/git.md) · [onboarding-and-user-docs](conventions/onboarding-and-user-docs.md) · [releasing](conventions/releasing.md) · [what checks each rule](conventions/checks.md)

### User guide (for people who install and self-host Avchetan)
[user-guide/](user-guide/README.md) — choose a setup, Standalone / Home Hub / Cloud setup, pairing, AI models, Tailscale, backups, troubleshooting. Drafts until each feature ships.

### Patterns
[Index](patterns/README.md) — repository write + outbox, platform adapters, deterministic IDs, processing lease, extraction schema, analysis tools, background jobs.

### Decisions
[ADR index](decisions/README.md)

### Planning
[roadmap.md](roadmap.md) · [open-questions.md](open-questions.md)

## Keeping docs alive

- Docs describe the **intended** system; when code deliberately diverges, update the doc in the same change.
- New architectural decision → new ADR (never rewrite an accepted ADR; supersede it).
- Keep each doc focused; link rather than duplicate.
