import { z } from 'zod';
import type { MainView } from './events';
import { callNative, type Invoke } from './ipc';

const recentAppsSchema = z.array(z.object({ app: z.string(), app_name: z.string() }));

/** What sits behind the dock (src-tauri/src/dock_look.rs): none on Windows 10. */
const backdropSchema = z.enum(['acrylic', 'mica', 'none']);
export type Backdrop = z.infer<typeof backdropSchema>;

const hotkeyStatusSchema = z.object({
  shortcut: z.string(),
  registered: z.boolean(),
  /** Error code when registration failed (e.g. `hotkey_unavailable`). */
  error: z.string().nullable(),
});
export type HotkeyStatus = z.infer<typeof hotkeyStatusSchema>;

/** Windows' accent in its text shades for light and dark (src-tauri/src/system_colour.rs). */
const systemAccentSchema = z.object({ light: z.string(), dark: z.string() }).nullable();
export type SystemAccent = z.infer<typeof systemAccentSchema>;

/** Window, tray and hotkey commands (src-tauri/src/windows.rs, tray.rs, hotkey.rs). */
export function createShell(invoke: Invoke) {
  return {
    hideDock: () => callNative(invoke, 'dock_hide', {}, z.null()),
    dockBackdrop: () => callNative(invoke, 'dock_look', {}, backdropSchema),
    /** The dock's height in CSS pixels; the top stays put. */
    fitDock: (height: number) => callNative(invoke, 'dock_fit', { height }, z.null()),
    /**
     * Mica behind the main window, or else a title bar in `caption`'s colours (`#rrggbb`); true
     * when Windows put Mica there (main_look.rs).
     */
    setMainMaterial: (
      mica: boolean,
      dark: boolean,
      caption: { background: string; text: string },
    ) => callNative(invoke, 'main_material', { mica, dark, caption }, z.boolean()),
    /** `day` (`YYYY-MM-DD`) opens that day in Days; `search` fills Search's box (or `/teach`'s, `/plan`'s). */
    openMain: (
      view: MainView = 'timeline',
      day: string | null = null,
      search: string | null = null,
    ) => callNative(invoke, 'main_open', { view, day, search }, z.null()),
    /** "Your daily brief is ready"; clicking it opens Days on `day` (src-tauri/src/notify.rs). */
    notifyBrief: (day: string) => callNative(invoke, 'brief_notify', { day }, z.null()),
    /** A task reminder titled `title`; clicking it opens Tasks (src-tauri/src/notify.rs). */
    notifyReminder: (title: string) => callNative(invoke, 'reminder_notify', { title }, z.null()),
    /** An item of `day`'s plan starts; clicking it opens that day (src-tauri/src/notify.rs). */
    notifyPlan: (title: string, day: string) =>
      callNative(invoke, 'plan_notify', { title, day }, z.null()),
    /** A screen time goal passed or reached; clicking it opens Screen time (notify.rs). */
    notifyGoal: (title: string) => callNative(invoke, 'goal_notify', { title }, z.null()),
    /** *Detailed log for 1 hour* turned on or off (src-tauri/src/commands/log.rs). */
    setDetailedLog: (detailed: boolean) =>
      callNative(invoke, 'log_set_detailed', { detailed }, z.null()),
    /** Windows' Text size as a factor, 1 to 2.25 (src-tauri/src/text_scale.rs). */
    textScale: () => callNative(invoke, 'text_scale', {}, z.number()),
    /** Windows' accent colour, or null when Windows doesn't say (src-tauri/src/system_colour.rs). */
    systemAccent: () => callNative(invoke, 'system_accent', {}, systemAccentSchema),
    /** Windows' colour picker over this window; the `#rrggbb` chosen, or null for Cancel. */
    pickColour: (initial: string) =>
      callNative(invoke, 'colour_pick', { initial }, z.string().nullable()),
    setTrayPending: (count: number) => callNative(invoke, 'tray_set_pending', { count }, z.null()),
    /**
     * The tray's pause item (window context and screen time) and **Forget the last hour**:
     * `pausedUntil` is a local time to show, e.g. "14:30".
     */
    setTrayContext: (enabled: boolean, pausedUntil: string | null, screenTime: boolean) =>
      callNative(invoke, 'tray_set_context', { enabled, pausedUntil, screenTime }, z.null()),
    /** The apps the hotkey was used over lately, newest first (memory only, src/context.rs). */
    recentApps: () => callNative(invoke, 'context_recent_apps', {}, recentAppsSchema),
    hotkeyStatus: () => callNative(invoke, 'hotkey_status', {}, hotkeyStatusSchema),
    setHotkey: (shortcut: string) =>
      callNative(invoke, 'hotkey_set', { shortcut }, hotkeyStatusSchema),
    /** Clipboard snap's shortcut (src-tauri/src/hotkey.rs); empty when turned off. */
    snapHotkeyStatus: () => callNative(invoke, 'snap_hotkey_status', {}, hotkeyStatusSchema),
    /** `''` turns clipboard snap off. */
    setSnapHotkey: (shortcut: string) =>
      callNative(invoke, 'snap_hotkey_set', { shortcut }, hotkeyStatusSchema),
  };
}

export type Shell = ReturnType<typeof createShell>;
