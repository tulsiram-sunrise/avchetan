# Android widget

A card on the phone's home screen with today's date and line (since v0.9.1) and a bar that opens the capture box in one tap. After **Save** you are back on the home screen. It is the fourth item of [Phase 6](../roadmap.md#phase-6--advancements-a-ambient-intelligence-); the microphone button is Phase 7.

## Why

On the PC the capture box is one shortcut away. On the phone, writing something down means finding the app, waiting for Days, and tapping **+**. The widget makes the phone as quick as the dock: tap, type, save, gone.

## What it looks like

Since v0.9.1 (chosen 2026-12-25 from four designs, [new look §6](new-look.md#6-v091-your-own-colours-and-the-extras)):

```
┌────────────────────────────────────┐
│ Friday, 25 December                │  ← tap: Today
│ 6 entries · 1 task still due       │
│ ╭────────────────────────────────╮ │
│ │ ✎  What's on your mind?   (mic)│ │  ← tap: capture box; mic: listening
│ ╰────────────────────────────────╯ │
└────────────────────────────────────┘
  Capture box, keyboard up  →  Save  →  back on the home screen
```

- **The card** (4 × 2 cells when added): the date, and below it today's line, *6 entries · 1 task still due* ("still due" counts as Today's summary row: due that day, not done). Its top opens Today. Under it, the write bar: the pen, *What's on your mind?* and the mic in an accent circle. The bar opens the capture box; the mic opens it already listening. Pen and mic are drawn from the app's icon set (`capture_widget_pen.xml`, `capture_widget_mic.xml`, the same shapes as in `packages/shared/src/appearance/icons.ts`); before v0.9.1 the mic was the 🎤 emoji and the bar had the app icon.
- **Short:** made one row high (under 100 dp), it is the bar alone, as before v0.9.1; a widget added before the update stays one row until you make it taller.
- **Size:** can be made narrower or wider, and from one row to taller.
- **Colours:** the theme's (v0.9.0): the app hands the theme's colours, light and dark, to the widget (`modules/widget-look`): the raised panel behind, the inset colour for the bar, text for the date, muted text for the line, hint and pen, the accent circle and the mic in its label colour. With **System** Android 12+ switches between them with its dark theme. Before the app has run, Classic's colours, or the wallpaper's on Android 12 and later.
- **What of yours it shows (since v0.9.1):** two counts, never what you wrote: how many entries today and how many tasks are still due. **With the app lock on, the card shows the date alone**, so nothing is on the home screen to read over your shoulder. Before v0.9.1 it showed nothing of yours.
- **Keeping it current:** while the app runs, a capture, a sync or a new day changes the line (`src/queries/widget-today.ts`). The app also keeps the next day's line (no entries yet, that day's tasks due), and the widget wakes just after midnight with an inexact alarm (it draws when the phone is next awake), so the date and line move on without the app.
- Listed in the phone's widget picker as **Avchetan · Quick capture**, with a preview image.

## What happens when you tap it

1. The app opens straight on the capture box (the same screen as **+**), with the keyboard up. Your unsaved text from last time is still there, as with **+**.
2. **Save** writes the entry locally, as every capture does, and the app goes to the background: you see the home screen again. Organizing and sync carry on as they do after any capture (right away while the app is still alive, otherwise in Android's background task).
3. **Back** without saving keeps the text as a draft and returns to the home screen too.

If the app was already open on another screen, the capture box opens over it. After **Save** you are on the home screen, and opening the app later shows the screen you were on.

Entries saved from the widget have `source = mobile_widget` (already in the [data model](../architecture/data-model.md); no schema change). Nothing shows the source yet; it is there for later statistics and for the Phase 7 microphone.

## How it's built

- **A small native widget, no new dependency.** A config plugin (`apps/mobile/plugins/capture-widget.js`) adds to the generated `android/` project: an `AppWidgetProvider` in Kotlin (`CaptureWidgetProvider`; since v0.9.1 written by `plugins/capture-widget-parts/provider.js`, with the layouts and drawings in `resources.js`), its two layouts (card and bar) and `appwidget-provider` XML, background and icon drawables, colours with night and Android 12 variants, the strings, and the `<receiver>` in the manifest. `android/` stays generated and uncommitted ([mobile](../architecture/mobile.md#build--run)).
- **The tap** is a `PendingIntent` that opens `avchetan://capture?from=widget` in this app. No JavaScript runs for the widget itself, and no work happens until you tap it.
- **The capture screen** (`app/capture.tsx`) reads `from=widget`: it saves with `source = mobile_widget`, and after **Save** or **Back** sends the app to the background instead of going back inside the app (Android's own Back behaviour on the root screen). The capture service takes the source as an argument.
- **After a force stop** Android cancels the widget's tap action and doesn't ask the widget to update again, so the tap does nothing. The app refreshes the widget each time it starts (`CaptureWidgetProvider.refresh`, called from `MainApplication.onCreate` by the same plugin), so opening the app once fixes it; the guide says so.
- **Logging:** "capture from widget" with the entry ID only (non-negotiable rule 11).

## Test builds without the APK

Building the Android APK takes most of a test build's 25 minutes, and most branches change only the PC. The [Release workflow](../conventions/releasing.md) changes with this item:

- A push to `release/<name>` builds only the Windows installer, unless the branch name contains `android` (for example `release/android-widget`), which builds both.
- **Run workflow** has an **Android APK** checkbox, on by default.
- A `v*` tag always builds both, as now.

## Errors

None new. A capture that fails shows the existing error and its Help link on the capture screen, and the app stays open so you can see it.

## Done when

- On the emulator: the widget is in the picker with its preview, can be added and resized, and follows light and dark mode.
- Tapping it with the app closed opens the capture box with the keyboard up; the time from tap to keyboard is measured and written in the roadmap.
- **Save** leaves you on the home screen; the entry is on Days with source `mobile_widget` and is organized and synced as usual (also checked on the real phone).
- **Back** keeps the draft; tapping the widget again shows it.
- Tapping it while the app is open on another screen works as described above.
- A capture test covers the source argument; the config plugin has a test that the generated files and manifest entry are there.
- A push to `release/<name>` without `android` in the name builds only the installer; `release/android-widget` builds both.
- The [Android guide](../user-guide/capture-on-android.md) has **Add the widget**, with a screenshot from the emulator.

## Not in this version

- The microphone button (Phase 7, [advancements §4](advancements.md#4-voice-capture-whisper)).
- Counts, tasks or the brief on the widget.
- A lock-screen shortcut or Quick Settings tile.
