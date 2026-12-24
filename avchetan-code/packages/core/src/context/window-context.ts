import { z } from 'zod';

/**
 * Window context (docs/product/window-context.md): the app and title of the window that was in
 * front when the hotkey opened the dock. The desktop shell reads the raw facts; everything that
 * decides what is kept lives here, so it is tested without Windows.
 */

/** What the shell reports (snake_case, as stored in `raw_logs.context`). */
export const windowContextSchema = z.object({
  app: z.string().min(1),
  app_name: z.string(),
  window_title: z.string(),
});
export type WindowContext = z.infer<typeof windowContextSchema>;

export const MAX_WINDOW_TITLE = 200;

/** Their titles are the page you are on: kept only with `browserTitles`. Lowercase file names. */
export const BROWSER_APPS = [
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'vivaldi.exe',
  'arc.exe',
] as const;

/** Password managers: nothing at all is recorded for them. Editable in Settings. */
export const DEFAULT_DENY_LIST = [
  '1Password.exe',
  'Bitwarden.exe',
  'KeePass.exe',
  'KeePassXC.exe',
  'Dashlane.exe',
  'LastPass.exe',
];

export const contextSettingsSchema = z.object({
  enabled: z.boolean(),
  browserTitles: z.boolean(),
  denyList: z.array(z.string()),
  /** UTC ISO time the pause ends, or '' when not paused (settings can't hold null). */
  pausedUntil: z.string(),
  /** Clipboard snap's switch: off, its shortcut isn't registered (clipboard-snap.md). */
  snapEnabled: z.boolean(),
});
export type ContextSettings = z.infer<typeof contextSettingsSchema>;

export const DEFAULT_CONTEXT_SETTINGS: ContextSettings = {
  enabled: true,
  browserTitles: false,
  denyList: DEFAULT_DENY_LIST,
  pausedUntil: '',
  snapEnabled: true,
};

/** What an entry keeps: the window title is left out for browsers or when empty. */
export type EntryWindowContext = { app: string; app_name: string; window_title?: string };

export function isPaused(settings: Pick<ContextSettings, 'pausedUntil'>, now: string): boolean {
  return settings.pausedUntil !== '' && settings.pausedUntil > now;
}

const sameApp = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export function isDenied(app: string, denyList: readonly string[]): boolean {
  return denyList.some((denied) => sameApp(denied, app));
}

export function isBrowser(app: string): boolean {
  return BROWSER_APPS.some((browser) => sameApp(browser, app));
}

/** The program's description; without one (the shell then sends the file name), `Notepad`. */
export function displayAppName(app: string, appName: string): string {
  const name = appName.trim();
  return name && name !== app ? name : app.replace(/.exe$/i, '');
}

function displayName(raw: WindowContext): string {
  return displayAppName(raw.app, raw.app_name);
}

/** Applies the switch, the pause, the deny-list and the browser rule. `now` is a UTC ISO time. */
export function filterContext(
  raw: WindowContext | null,
  settings: ContextSettings,
  now: string,
): EntryWindowContext | null {
  if (!raw || !settings.enabled || isPaused(settings, now)) return null;
  if (isDenied(raw.app, settings.denyList)) return null;
  const title = raw.window_title.trim().slice(0, MAX_WINDOW_TITLE);
  const keepTitle = title !== '' && (settings.browserTitles || !isBrowser(raw.app));
  return {
    app: raw.app,
    app_name: displayName(raw),
    ...(keepTitle ? { window_title: title } : {}),
  };
}

/** The window part of an entry's context, for display; null when there is none. */
export function windowContextOf(context: Record<string, unknown>): EntryWindowContext | null {
  const parsed = z
    .object({
      app: z.string(),
      app_name: z.string().optional(),
      window_title: z.string().optional(),
    })
    .safeParse(context);
  if (!parsed.success) return null;
  const { app, app_name, window_title } = parsed.data;
  return { app, app_name: app_name || app, ...(window_title ? { window_title } : {}) };
}
