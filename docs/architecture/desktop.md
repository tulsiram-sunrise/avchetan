# Desktop App (`apps/desktop`, Tauri v2)

Primary target: **Windows 11**. macOS/Linux should work where Tauri does, but are not tested until needed.

## Principles

- Rust is a **thin native shell**: windows, hotkeys, tray, keychain, active window and clipboard, voice (whisper.cpp), screen time's collector, the hub process, every HTTP request. All business logic is TypeScript in the webview using `@avchetan/*` packages.
- The dock must appear in < 100 ms after the hotkey; the webview stays alive while hidden (never destroyed).

## Windows

| Label | Purpose | Config |
|---|---|---|
| `dock` | Capture / Ask / Command HUD | 520 wide; its height follows what it shows (`dock_fit`, 56–640), `decorations: false`, `transparent: true`, `alwaysOnTop: true`, `skipTaskbar: true`, `resizable: false`, `visible: false`. On Windows 11 `dock_look.rs` puts Acrylic (22H2+) or Mica behind it with Windows' rounded corners and shadow; on Windows 10 the page draws a translucent panel with its own shadow |
| `main` | Full window: timeline, tasks, tags, people, settings | Normal decorated, resizable, taskbar visible, created on demand, hidden (not closed) on close. On Windows 11 it is created transparent: `main_look.rs` puts Mica behind it while Mica is the theme, and otherwise colours its title bar with the theme's page colour |

- Visual: Acrylic or Mica behind the dock on Windows 11 (`dock_look.rs`, above), a translucent panel elsewhere, how much shows through set in Settings → Capture box (*See-through*); rounded corners, subtle border, respects light/dark.
- Position: centered horizontally in the upper third of the work area of the monitor containing the cursor, each time it opens (Rust, `windows.rs`).

## Summoning & dismissal

- **Global hotkey** (`tauri-plugin-global-shortcut`): default **`Ctrl+Shift+Space`** — configurable. (`Alt+Space` from the original spec conflicts with the Windows window menu and PowerToys Run; allowed as an opt-in.) Registration failure → notification + settings prompt.
- Hotkey handler (Rust): (1) capture previous foreground window context (Phase 6), (2) show + focus dock, (3) emit `dock:shown` with context to the webview. If already visible and focused → hide.
- **Tray** (`tray.rs`): left-click toggles the dock; right-click menu: *Open Avchetan* (main window), *Preferences*, *Pending: N* (disabled label), *Pause window context for 1 hour* (with screen time when it is on) / *Resume now* ([window context](../product/window-context.md)), *Forget the last hour* (screen time), *Quit Avchetan*. The tooltip shows the pending count.
- **Auto-hide on blur**: when the dock loses focus it hides 100 ms later unless it got focus back (a tray click) or Windows Hello is asking (app lock). The unsent text is kept in local settings 500 ms after typing stops (`services/draft.ts`), so it survives hiding and restarts.
- `Esc` → hide. `Enter` → submit. `Shift+Enter` → newline. `Ctrl+Enter` in Ask answer → open in main window.

## Dock UI

- Single input with mode indicator (Capture · Ask `?` · Command `/`), and a mic for [voice capture](../product/voice-capture.md) (hold the shortcut, or press the mic).
- Below: last ~5 captures with status badges (pending / processed / error), each expandable to show extracted children.
- Ask answers stream into a panel with citation chips.
- Footer: offline indicator, pending count, sync state.
- All keyboard-driven; mouse optional.

## Rust surface (`src-tauri/src/`)

```
lib.rs            builder: plugins, setup, command list
error.rs          CommandError { code, message }
windows.rs        dock show/hide/toggle + positioning, blur → hide, main window (dock_hide, main_open)
dock_look.rs      Acrylic or Mica behind the dock on Windows 11
main_look.rs      Mica or a themed title bar for the main window (Windows 11)
hotkey.rs         global shortcuts: dock + clipboard snap (hotkey_status, hotkey_set, snap_hotkey_status, snap_hotkey_set)
tray.rs           tray icon + menu (tray_set_pending, tray_set_context)
context.rs        the window in front when the shortcut fires, recent apps (previous_window_context, context_recent_apps)
clipboard.rs      read_clipboard_text: text only, cut to 4 KB, skips private-marked content (clipboard snap); private copies
notify.rs         reminders, plan starts, goals and the brief's notification (reminder_notify, plan_notify, goal_notify, brief_notify)
app_lock.rs       app lock state for both windows, Windows Hello, lock on session lock/sleep (lock_status, lock_configure, lock_available, lock_unlock)
session.rs        one hidden window's thread for Windows' events: lock, unlock, sleep, wake, a new window in front (SetWinEventHook); app lock and screen time subscribe
screen_time/      screen time's collector, sessions in memory only (screen_configure, screen_take_sessions, screen_ack_sessions, screen_app_icons, screen_forget, screen_status)  (v0.8.0)
voice/            microphone, whisper.cpp transcription, model downloads and unloading (voice_*)  (Phase 7)
db_crypt/         SQLCipher keys and the one-time conversion of a plain database (v0.6.0)
allow_list.rs     the addresses the PC may reach (below)
backup_crypto.rs, export_zip.rs   encrypted backups and export ZIPs
mdns.rs           the hub announced on the home network
nearby.rs         the PC shown to phones over Bluetooth, 5 minutes at a time
detailed_log.rs, text_scale.rs    the detailed log switch, Windows' text size
commands/
  db.rs           db_open / db_run / db_values / db_batch / db_rollback, db_unlock, db_start_fresh  (rusqlite, one connection per window, ADR-0019)
  secrets.rs      secret_get / secret_set / secret_delete  (keyring crate)
  http.rs         every request the webview makes (below)
  hub/            the Home Hub process (below)
  data/           backups, exports, data folders
  log.rs, network.rs, private.rs
```
- Commands return `Result<T, CommandError>` where `CommandError` serializes to `{ code, message }`; the TS side wraps them in typed functions in `apps/desktop/src/native/*.ts` and validates results with Zod.
- Capabilities file (`src-tauri/capabilities/*.json`) grants the minimum permissions per window (the dock can't open arbitrary URLs; HTTP plugin scope limited to configured provider hosts + sync server, plus `localhost` for Ollama).

## Plugins

`global-shortcut`, `autostart` (start at login, on by default the first time only), `single-instance` (second launch shows the dock), `window-state` (main window), `opener` (help links open in the browser, scoped to the guide site), `dialog` (choosing files). Later: `positioner` (anchor options), `process`, `updater`. SQLite goes through our own commands, not the `sql` plugin ([ADR-0019](../decisions/0019-desktop-sqlite-own-commands.md)). Secrets use the `keyring` crate (3.x), not `stronghold`. Notifications use the `tauri-winrt-notification` crate directly (`src-tauri/src/notify.rs`), not the `notification` plugin, because a click must open Days on the brief's day; the installed app shows them under its bundle identifier, a dev build under PowerShell's.

## HTTP

Every request from the app (models, Ollama, the hub or server) is made by Rust rather than the webview, through our own command (`src-tauri/src/commands/http.rs`, since v0.6.0; before, the `http` plugin). `src/native/http.ts` is the webview's `fetch`: it sends the body raw with the method, address and headers in one header (`x-avchetan-fetch`), then reads the reply a piece at a time (`http_read_body`), so Ask and a model's streamed reply arrive as they come; an `AbortSignal` calls `http_cancel`.

**Only to addresses the PC saved** ([security spec §7](../product/security-v0.6.0.md#7-the-pc-only-talks-to-addresses-you-saved)). For every request, and every redirect, Rust builds the allow list from the database (`src-tauri/src/allow_list.rs`): the hub addresses in `settings['sync.serverUrls']` and the hub's own report (`sync_state['learned_urls']`), the AI services in `settings['llm.slots']` (a typed `baseUrl`, or the fixed host of Groq, Google, OpenAI or Anthropic; keep that table in step with the adapters), Ollama on `localhost:11434` and `127.0.0.1:11434`, and the loopback port of the hub this app runs while it is on. An address is its scheme, host and port. One exact address is allowed besides, for `GET` only and not as a host: the latest release on `api.github.com`, for the daily check for a new version (`is_update_check`; the check is core's `updates/new-version.ts`, and it stops at the setting `updates.check`). Pairing and an AI model's **Test** reach an address before it is saved, so they use `platform.fetchForNow`, which allows that address for 10 minutes (decided 2026-12-04: settings-based, no confirmation dialog). Anything else is refused with `address_not_allowed`, logged at `warn` by host only. Code running inside the webview can change the settings, so this stops a bug or a crafted value steering a request elsewhere, not an attacker already running script in the window; the CSP is what keeps other code out. The capability file no longer has an `http` permission at all.

The app sends **no `Origin` header**: the window's origin is `http://localhost:1420` in a development build but `http://tauri.localhost` once installed, and Ollama refuses the latter with 403. Rust drops `Origin`, `Host`, `Content-Length` and `Connection` from what the webview passes.

Failures: `withStandardFailures` (`@avchetan/shared`, also used by the phone for `expo/fetch`) turns them into standard fetch failures the AI SDK and sync recognize (an abort into an `AbortError`, anything else into `TypeError('fetch failed')`), except `address_not_allowed`, which keeps its code so it shows its own message. A connection gives up after 15 s; a reply that stays silent for 5 minutes ends (Ollama loading a model can take a while before its first word).

## Data layer

- SQLite file in the app data dir (`avchetan.db`), WAL mode, encrypted with SQLCipher from v0.6.0 (rusqlite's `bundled-sqlcipher-vendored-openssl`; `src-tauri/src/db_crypt/`). At start a thread gets it ready before any window's `db_open` returns: it finds the key (Credential Manager `db:key`, else the copy `avchetan.db.key.age` opened with a recovery key this PC holds), makes one for a new database, or converts a plain one once (backup, `sqlcipher_export`, full integrity check and every table's row count, then the swap). Without a key it opens with `database_needs_recovery_key` or `database_key_lost`, and the windows show the locked screen (`database-locked.tsx`; `db_unlock`, `db_start_fresh`, then the `database:ready` event). A PC without a recovery key keeps a plain database until it has one (decided 2026-12-06). Each connection gets the raw key (`PRAGMA key = "x'…'"`) first, so no passphrase derivation runs per connection.
- Drizzle `sqlite-proxy` driver forwarding to the app's own `db_run`/`db_values` commands (`apps/desktop/src/native/sqlite.ts` → `src-tauri/src/commands/db.rs`), one connection per window ([ADR-0019](../decisions/0019-desktop-sqlite-own-commands.md)). Migrations bundled and run at startup (`openClientStore`) before the UI renders anything that reads data.
- In dev, each capture logs its duration and the rolling p95 at `debug` (`capture committed`).
- Measure the capture path in Phase 2; if IPC overhead pushes it over 10 ms, move the capture transaction into a dedicated Rust command (documented fallback).

## Background work

Runs in the dock webview (always alive): pending processor, sync engine timers, daily brief runner (`services/brief.ts`, around core's `createDeviceBriefMaker`; the main window asks it with the `brief:make` event and follows `brief:state`, because a brief can take minutes, longer than an action may). WebView2 could throttle timers in a hidden window; so far they keep firing, and the fallback (a 30 s heartbeat event from Rust) hasn't been needed. In a development build `dock/timer-probe.ts` logs how late each timer fires, to check again.

## Frontend stack

Vite + React + TypeScript + Tailwind. State: Zustand (UI state), TanStack Query (data reads; any `logs:changed`/`sync:done` event marks every query stale, and the query functions and keys are shared with the phone from `@avchetan/core`). No router: `main-window/main-app.tsx` switches between pages, inside the layout chosen in Settings → Appearance (`main-window/frame/`: flat or grouped sidebar, icon rail, top tabs; the Ctrl+K palette). Two Vite entry points: `dock.html`, `main.html`. The theme's colours and shapes are CSS variables (`services/appearance.ts`); Today's presentation is `main-window/day-entries.tsx`. Screenshot tests (`looks/`, Playwright with Microsoft Edge) open the Vite build with a stand-in for the Rust shell over an in-memory made-up day.

The Settings page is in tabs (`services/settings-tabs.ts`): AI, Capture box, Voice, Screen time, Daily brief, Privacy, Hub & sync, Your data, General. The last tab is kept in `localStorage` (shared by the windows, a convenience only). To open Settings on a tab, a window saves the tab there, then sends `main:navigate` with `view: 'settings'` and `tab`, since Settings may not be open yet.

## Backups and export

- The dock (it never closes) runs `startDailyBackups` from `@avchetan/db`: on start and then hourly, it asks Rust for today's copy. `backup_create` (`commands/data/`) exports a plain copy on a connection of its own (`sqlcipher_export` into an attached plain database, in one read transaction; plain even when the database is encrypted, so the recovery key alone opens a backup), encrypts it to the recovery key, opens it again to check it, renames it to `<app data>/backups/avchetan-YYYY-MM-DD.db.age` and keeps the newest 7 ([ADR-0036](../decisions/0036-recovery-key-age-identity.md#backups-day-11-2026-12-04)).
- **Settings → Your data**: *Export everything* builds the files in TypeScript (`store.exportData()` + `exportFiles()`), and `export_write` writes them under `Documents/Avchetan exports/<dated folder>/`. `data_folder_open` opens the backups or exports folder. Rust accepts only plain file names, so the webview can't write outside those folders.

## Packaging

Windows installer via Tauri bundler (NSIS), per-user, in `%LOCALAPPDATA%Avchetan`. App identifier `app.avchetan`. `build:release` adds the hub program and PGlite's folders beside the app ([Releasing](../conventions/releasing.md)). Code signing deferred. Anything that differs between a development and an installed build (the window origin, paths beside the exe) is tried on the installed app before a step is called done.

## Hub mode (Home Hub deployment)

When the user chooses *Home Hub* in the setup wizard ([deployment-modes](deployment-modes.md#2-home-hub)):
- The desktop app launches `apps/server` as a **Tauri sidecar** (`externalBin`: the server built by `build:sidecar` as a Node single executable, with PGlite's folders beside it as resources; PGlite data dir under the app data folder; [ADR-0024](../decisions/0024-hub-sidecar-node-single-executable.md)), restarts it if it crashes, and stops it on quit by closing its stdin (`SHUTDOWN_ON_STDIN_CLOSE=true`), which also stops it cleanly if the app crashes (or keeps it running from the tray if "keep hub running" is on).
- Hub on: a new setup secret and the hub's key (`hub:server:key`, Rust-only) in the keychain, and this PC pairs with its hub; detect Ollama (`http://localhost:11434/api/tags`), list installed models, suggest slot presets; offer to add a Windows firewall rule for port 8787 on *Private* networks; detect Tailscale and show its hostname.
- Settings → *Hub & sync* → *Home Hub on this PC*: status, port, data folder, logs, backups, embedding backlog (`/v2/status`), *Pair a phone or PC* (QR, *Copy as text*).
- The desktop app itself syncs to `http://localhost:8787` and extracts locally with Ollama.
- The hub's data key ([ADR-0045](../decisions/0045-encrypted-hub-data-folder.md)) is made and kept by `commands/hub/encryption.rs` in Credential Manager, where the webview can't read it. `hub_status` carries what the hub says about its data (`data`), `hub_unlock` opens locked data with a recovery key, and `old_data.rs` lists and deletes what restores left aside.
- Rust surface (`commands/hub/`): `hub_status`, `hub_configure` (saves `<app data>/hub/hub.json`: on/off, port, model slots, no secrets, and starts, restarts or stops the process to match) and `hub_import_data` (copies another hub's `pglite-data` into an empty `<app data>/hub/pglite-data`). Rust reads the token (`hub:server:token`) and any provider keys from the keychain and passes them to the process as env vars, with nothing else from the app's environment but what Node needs. It keeps the last 200 log lines for the settings screen. The program is found beside the app's own executable, or in a development build where `build:sidecar` puts it.
