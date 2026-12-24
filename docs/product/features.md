# Features

Feature catalogue grouped by roadmap phase. "Done when" criteria live in [roadmap.md](../roadmap.md); advanced capabilities are detailed in [advancements.md](advancements.md).

## Core user flows

### 1. Capture (desktop)
1. User presses `Ctrl+Shift+Space` (configurable) anywhere in the OS.
2. Dock appears (centered or top-right, last position remembered), input focused, previous draft restored.
3. User types: *"Ran 5k in 26m at Nehru Park with Aman. Right knee felt tight. Need to foam roll tonight #running"* and presses Enter.
4. Input clears, a small "saved" tick shows, entry appears at the top of the dock's recent list with a *pending* badge. (< 10 ms)
5. In the background, extraction produces: activity `workout` "5K run" `{distance_km: 5, duration_min: 26}`; task "Foam roll" due today; tags `#running` (explicit), `knee-tightness`, `recovery` (inferred); entities person *Aman*, place *Nehru Park*. Badge turns to *processed*.
6. Clicking outside hides the dock.

### 2. Capture (Android)
The **+** button, the home screen widget, or text shared from another app opens the capture box → Save. Same pipeline ([capture on Android](../user-guide/capture-on-android.md)).

### 3. Review
- **Days** (from v0.2.0; was *Today / timeline*): one day at a time with a week strip and a month calendar, category-coloured dots, the day's summary, tasks and entries ([days view](days-view.md)).
- **Tasks**: open tasks grouped by due (overdue, today, upcoming, someday); tap to complete.
- **Pending & errors**: entries awaiting extraction or failed, with "retry" and "edit & re-extract".
- **Edit**: any extracted item can be edited; edits mark it `is_user_edited` so re-extraction won't overwrite it.

### 4. Ask
Type `? what did I bench last week` in the dock (or the Ask tab on mobile). The analysis model answers using SQL tools and semantic search, citing source logs.

### 5. Organize
- Categories: the LLM picks one per item from the current list or proposes a new one; the user can create, rename, merge, recolor and archive categories, and review LLM-created ones ("keep / rename / merge into…").
- `#tag` in text → explicit tag. `#parent/child` → nested tag.
- Projects (Engineering, Fitness, Finance, …) assigned by the LLM from the user's project list or manually.
- Tag manager: rename, merge, re-parent, recolor.

### 6. Settings
Deployment mode (Standalone / Home Hub / Cloud), providers & API keys, model slots (extraction / analysis / embedding / transcription, incl. `delegate`/`hub` modes), hotkey, dock position, timezone, hub or server addresses and pairing (a code from a paired device, or a PC's server key and setup secret), hub controls (desktop), category creation policy, daily brief time, privacy rules.

### 7. Set up without any paid server (Home Hub)
A user with a capable PC and an Android phone: install Avchetan desktop + Ollama → wizard: *Home Hub* → hub starts inside the desktop app, Ollama models detected → *Pair a phone* QR → phone scans it → phone syncs over Wi-Fi (or Tailscale when away), and its extraction and Ask run on the PC. See [deployment-modes.md](../architecture/deployment-modes.md).

## Feature list by phase

| Phase | Features |
|---|---|
| 1 — Foundation | Data model (incl. categories with seeds, tags, projects, entities tables), repositories, outbox, migrations |
| 2 — Desktop shell | Dock window, hotkey, tray, blur-hide with draft, instant local capture, recent list, pending badge |
| 3 — Extraction & organization | Provider settings + keychain, extraction pipeline, tags/projects, timeline + tasks views (desktop "full" window), retry/error UI, Ask mode with local SQL tools |
| 4 — Android | Capture sheet, timeline, tasks, settings, on-device extraction, secure key storage |
| 5 — Sync, semantic & deployment modes | Server (Postgres or PGlite), push/pull sync, QR pairing, multi-URL, server fallback + delegate extraction, `/v1/ask`, embeddings, semantic search, Home Hub (headless) |
| 5b — Built-in Home Hub | Hub mode inside the desktop app (sidecar), setup wizard, Ollama detection, firewall/Tailscale helpers |
| 6 — Advancements A | Active window context, clipboard snap, command mode, daily brief, notifications |
| 7 — Advancements B | Voice capture (desktop push-to-talk, Android widget), knowledge graph queries, weekly pattern detection, privacy-local routing |
| v0.2.0 – v0.8.1 | Days view and more AI providers (v0.2.0), app lock (v0.3.0), finding and using data and the capture box redesign (v0.4.0), tasks, routines and reminders (v0.5.0), security: per-device keys, encrypted hub traffic, the recovery key and encrypted backups (v0.6.0), faster and clearer answers (v0.7.0), screen time (v0.8.0) and telling projects apart in it (v0.8.1). Each has its section in the [roadmap](../roadmap.md) and its product page |

## Input syntax (dock & mobile)

| Prefix | Mode | Behavior |
|---|---|---|
| *(none)* | Capture | Save as raw log → extraction |
| `?` | Ask | Analysis model answers; nothing is saved (query history is local-only) |
| `/` | Command | On the PC, deterministic actions `/done <words>`, `/find <words>`, `/brief`, `/sync`, `/undo`, `/settings <tab>`, `/lock`, `/unlock`, and anything else is read by the AI and confirmed; the phone has `/done` and `/undo` ([command mode](command-mode.md)) |
| `#tag` anywhere | Explicit tag | Parsed deterministically (not by the LLM) |
| `!private` anywhere | Privacy | Entry is never sent to a cloud model (Phase 7; see advancements) |
