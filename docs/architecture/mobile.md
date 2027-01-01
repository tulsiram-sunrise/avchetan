# Mobile App (`apps/mobile`, Expo)

**Android first.** iOS is a later target; avoid Android-only APIs in shared code paths and isolate them behind adapters so iOS can be added without refactoring.

## Stack

- Expo (latest stable SDK at scaffold time — not 52 as in the original spec) with **development builds** (Expo Go can't host all native modules we need).
- Expo Router (file-based routes in `app/`).
- `expo-sqlite` (async API) wrapped as a `SqliteExecutor` (`run` + `values`) and passed to `openClientStore` from `@avchetan/db/sqlite`. Like desktop, it uses Drizzle's proxy driver, so both clients share one database type and transaction model; migrations come bundled in `@avchetan/db`.
- `expo-secure-store` for API keys and the device's sync key.
- `@react-native-community/netinfo` for connectivity.
- `expo-background-task` for periodic sync/processing (best-effort, ~15 min minimum on Android).
- `expo-notifications` for the daily brief reminder: a local notification at the brief time, scheduled once the day has an entry (`src/services/brief-reminder.ts`). The brief itself is made when the app is open, not in the background ([daily brief](../product/daily-brief.md)).
- UI: React Native + NativeWind (Tailwind classes), with colours from the theme shown (`packages/shared/src/appearance`, set as NativeWind variables by `src/theme/theme.tsx`, which also feeds React Navigation), and text in the theme's fonts through `src/ui/text.tsx` (never react-native's Text). The tab bar follows the layout picked in More → Appearance (`src/navigation/tab-bars.ts`, `app/(tabs)/_layout.tsx`). Capture is a native `formSheet`, so it needs no bottom sheet library. Keep buttons out of the keyboard's way: Save sits at the top of the sheet.
- State: Zustand + TanStack Query (same pattern as desktop). There's one process, so writes call core's shared write actions directly (`runWrite` from `packages/core/src/writes/actions.ts`, through `useAction`/`useWrite` in `src/queries/`), the same actions the desktop's dock runs for its windows.
- LLM: `@avchetan/core` with `expo/fetch` injected (streaming support). The AI SDK needs no extra polyfills on Hermes: streaming, tool calls, `AbortSignal.any` and `AbortSignal.timeout` were checked on an emulator.
- Required polyfill: `crypto.getRandomValues` (used by `uuid` in `@avchetan/shared` for `newId()`), from `expo-crypto`, in `src/polyfills.ts`, which `index.ts` imports first. `@avchetan/shared` date helpers use `Intl.DateTimeFormat` with `timeZone`, which works on Hermes. Android may report an older zone name, such as `Asia/Calcutta`.
- Android backup is off (`allowBackup: false`), so entries and keystore items never go to a Google account. Instead, the app keeps 7 daily backups in its private storage (`<files>/SQLite/backups`), each encrypted to the recovery key (no recovery key, no backup: `backup_needs_recovery_key`), and **More → Your data** exports to a folder the person picks through the Storage Access Framework (`expo-file-system`), with no extra permission: by default one ZIP locked with the recovery key, plain JSON + CSV only after a warning.
- NetInfo's reachability check is off, because it pings a Google address. The app relies on Android's connected state, so a phone on a home network without internet still counts as online and can reach a Home Hub.
- Version pins: React must match the version Expo ships, so mobile can lag behind desktop's React. `pnpm-workspace.yaml` overrides two Expo packages to stay within pnpm's release-age check; remove those overrides when upgrading Expo.

## Screens (routes)

```
app/
  _layout.tsx            providers, DB init, migrations, sync bootstrap, app lock
  (tabs)/
    index.tsx            Today — timeline grouped by logged_date, pending badges, setup card
    tasks.tsx            Overdue / Today / Upcoming / Someday
    ask.tsx              Ask mode (chat-style, citations)
    more.tsx             the other pages and Settings, with a search box
  capture.tsx            Native sheet (also opened by `avchetan://capture`, the widget and shares)
  log/[id].tsx           Raw log detail + extracted items, edit, re-extract
  search.tsx, trends.tsx, tags.tsx, tag.tsx, projects.tsx, project/[id].tsx,
  people/index.tsx, people/[id].tsx, routines.tsx, routine/[id].tsx,
  plan-day.tsx           Plan my day (also opened by `/plan`); survives the app lock's unmount
  setup.tsx              first-run choice: pair with a hub, or a model on this phone
  recovery-key.tsx
  settings/              ai-models, sync, pair, brief, reminders, voice, time-zone, private-tags,
                         learned, app-lock, data, check, log, about
```

**One list of pages:** `src/navigation/menu.ts` holds every item in More with its hint, other names and the settings inside it. The menu, its search box (`src/services/menu-search.ts`) and `/open` (`src/services/open-places.ts`) all read it. A new settings screen, switch or section title goes in it: `menu.test.ts` fails when one is missing or a listed setting is no longer on its page.

A floating capture button sits on every tab except Ask, which has its own input. Capture sheet: multiline input, Save, mic button (Phase 7).

An edit replaces the raw log with a new one, so the entry screen moves to the new ID after saving. `expo/fetch` fails differently from standard fetch, so `withStandardFailures` (`@avchetan/shared`, shared with the desktop) makes connection failures look standard, or the AI SDK wouldn't treat them as being offline.

## Background & lifecycle

- App foreground → sync cycle → pending processor. The processor is woken each time the app becomes active.
- Background task (every ~15 min, OS-dependent): `backgroundPlan` (`src/services/background-plan.ts`) decides what a run does, so a run with nothing to do keeps the phone asleep: sync when changes wait to be sent or the last pull is an hour old (and the hub isn't in a wait after failing), then organize a few of this phone's entries (`MAX_LOGS_PER_RUN`) if a model answers, and sync again. `src/services/background.ts` defines it when the bundle loads, because Android can start it with no screen, and the screens and the task share `getAppServices()`.
- Phone screen time (v0.10.0, while turned on): each background run and each opening first reads Android's usage events since the last read (`src/services/screen-usage.ts` → `createUsageRecorder` in core → `modules/screen-usage`, Kotlin over `UsageStatsManager`), and saves the hours, where it stopped (`screen.phone_read_until`) and the apps' icons. A short visit to an app that follows your project (`PHONE_FOLLOW_APPS`) still going at a read is left for the next one, which starts at that visit. The switch in More → Screen time settings and the card on Today go through the recorder's `setEnabled`, never the setting alone. Its rows alone don't make a background run sync (`isWorthSyncingFor`): they go with the hourly pull or the next real change, so the phone isn't kept awake every 15 minutes. The module names only apps with a launcher icon (`<queries>`), not every installed package.
- Register the task only once. `registerTaskAsync` cancels and re-enqueues the work, so calling it on each launch would restart the 15 minute clock and cancel a run in progress. WorkManager also ignores a forced job until the interval has passed, so test it at least 15 minutes after registering.
- Extraction on device only for logs captured on this device; server fallback covers logs left pending while the phone sleeps.
- In Home Hub mode the default is extraction `delegate` + analysis `hub`: the phone makes no LLM calls; it captures, syncs, and asks the hub ([deployment-modes](deployment-modes.md#llm-work-for-the-phone-delegate-to-hub)).

## Connecting to a server

- First run: until the phone can organize entries, Today shows a setup card leading to `setup.tsx`: *Pair with the hub on my PC* (scan the QR code) or *Use an AI provider on this phone*. **More → Sync** also offers pairing.
- QR scan via `expo-camera`, or the same code pasted as text; the device makes its key pair (private key → secure store); URLs → `sync.serverUrls` (tried in order, LAN first, then Tailscale).
- Settings show which URL is in use, last sync, and hub status (`/v2/status`).

## Android home-screen widgets (Phase 6–7, v0.9.1, v0.10.0)

- A small native widget added by our own config plugin (`plugins/capture-widget.js`): a Kotlin `AppWidgetProvider`, its layout and XML; no widget library and no JavaScript for the widget ([android-widget](../product/android-widget.md)).
- Phase 6: a *What's on your mind?* bar → deep link `avchetan://capture?from=widget` (source `mobile_widget`); **Save** sends the app to the background.
- Phase 7: a mic button opens the capture screen already listening (`avchetan://capture?from=widget&voice=1`, Android's on-device recognizer); the text lands in the box for review, source `mobile_voice` ([voice-capture](../product/voice-capture.md)).
- v0.9.1: a 4×2 card with the date and today's line (counts only; none with the app lock on) above the bar, the bar alone when one row high. The app keeps the line, and the next day's, in the widget module's SharedPreferences (`modules/widget-look`, `setToday`, from `src/queries/widget-today.ts`); the provider wakes just after midnight with an inexact `AlarmManager` alarm. Its top opens `avchetan://` (Today).
- v0.10.0: a second widget, **Screen time** (`plugins/screen-time-widget.js`; [spec](../product/phone-screen-time.md#6-the-screen-time-widget)), wide, narrow or one row high by its size. `src/services/update-screen-widget.ts` reads today from the database, cuts it down to what may show (`screenWidget`, tested) and hands it over as JSON (`setScreenTime`). It runs when a query it depends on changes while the app is open (`src/queries/screen-widget.ts`), and in the background run after the usage read and after the sync. The provider draws the bars as two white pictures, coloured by the theme's chart colours. Both widgets share `WidgetSupport.kt` (`capture-widget-parts/support.js`): links, the midnight alarm and the theme's colours.

## Ollama on mobile

Preferred: don't call Ollama from the phone — use the hub (`delegate` / `hub` slots), which talks to Ollama on localhost; the phone's requests to the hub are sealed with its own key.
Optional (advanced, Tailscale only): point the `ollama` provider at the PC's Tailscale address. Requires Ollama `OLLAMA_HOST=0.0.0.0` on the PC; Ollama has no auth, so never do this on an untrusted network. Android allows cleartext app-wide (`usesCleartextTraffic`, since a home network's address can't be named in advance), and the app itself refuses plain `http://` to anything but this device, a private LAN or Tailscale (`assertSafeModelUrl`, `assertSafeServerUrl`).

## Build & run

- `pnpm --filter @avchetan/mobile dev` → Metro; Android emulator or physical device via USB.
- `pnpm --filter @avchetan/mobile bundle` → the Android Hermes bundle, with no SDK or device needed. CI runs it.
- Builds: local `expo run:android` or EAS Build (preview profile → APK for sideloading). `android/` is generated from `app.json` and is not committed. Release builds run R8, so a library that loads classes by reflection needs a keep rule (`expo-build-properties` in `app.json`).
- Windows: native builds need CMake 3.31.6 and `LongPathsEnabled`, because CMake's object paths under pnpm reach about 320 characters and the Ninja in Android's default CMake can't pass 260. `plugins/long-native-paths.js` selects that CMake. Setup is in the [app README](../../avchetan-code/apps/mobile/README.md).
- Monorepo: Expo's default Metro config finds the pnpm workspace and resolves `@avchetan/*` to source (no prebuild step for packages).
