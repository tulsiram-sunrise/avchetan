import { requireOptionalNativeModule } from 'expo';

/** The widget's colour roles (plugins/capture-widget-parts/resources.js). */
export type WidgetRole =
  | 'background'
  | 'inset'
  | 'ink'
  | 'hint'
  | 'accent'
  | 'onAccent'
  | 'chart1'
  | 'chart2';

/** The widget's colours as Android keeps them: `light_background`, …, `dark_onAccent`, `mode`. */
export type WidgetLook = Record<`${'light' | 'dark'}_${WidgetRole}` | 'mode', string>;

/**
 * Today's line for the card (*6 entries · 1 task still due*), and the next day's, so the widget
 * moves on at midnight without the app; the dates are local dates in `today_zone`.
 */
export type WidgetToday = {
  today_date: string;
  today_text: string;
  next_date: string;
  next_text: string;
  today_zone: string;
};

/** One of the top apps: its icon as a base64 PNG, or the coloured letter that stands for it. */
export type WidgetApp = {
  name: string;
  time: string;
  png: string | null;
  letter: string;
  colour: string;
};

/** `goals` for the wide form; `totalGoal`, about the total, for the small ones. */
type WidgetGoals = { goals: WidgetGoal[]; totalGoal: WidgetGoal | null };

/** A goal in words: its line on the widget, and what a screen reader says instead. */
export type WidgetGoal = { name: string; time: string; said: string };

/**
 * Today's screen time for its widget, as much as may show: only which day it is when hidden, the
 * total alone, or all of it. `total` is null before the day's first minute; `hours` are each
 * hour's PC and phone bars, as shares of the tallest bar's height.
 */
export type WidgetScreenTime = { day: string; zone: string } & (
  | { show: 'hide' }
  | { show: 'total' | 'apps'; total: null }
  | ({ show: 'total'; total: string } & WidgetGoals)
  | ({
      show: 'apps';
      total: string;
      split: string | null;
      hours: [pc: number, phone: number][];
      apps: WidgetApp[];
    } & WidgetGoals)
);

/**
 * The widget's colours and line, and the wallpaper's colour (android/…/WidgetLookModule.kt);
 * absent in tests and on the web.
 */
const native = requireOptionalNativeModule<{
  setLook(look: WidgetLook): void;
  setToday(today: Partial<WidgetToday>): void;
  setScreenTime(json: string): void;
  wallpaperAccent(): WallpaperAccent | null;
}>('WidgetLook');

/** Android 12+'s wallpaper colour in the shades Android uses on light and on dark backgrounds. */
export type WallpaperAccent = { light: string; dark: string };

/** Null before Android 12, in tests and on the web. */
export function wallpaperAccent(): WallpaperAccent | null {
  return native?.wallpaperAccent() ?? null;
}

/** Hands the theme's colours to the home-screen widget, which draws itself in them. */
export function setWidgetLook(look: WidgetLook): void {
  native?.setLook(look);
}

/** Hands today's line to the widget; `null` takes it away (the date stays). */
export function setWidgetToday(today: WidgetToday | null): void {
  native?.setToday(today ?? {});
}

/** Hands today's screen time to its widget, which keeps it until the next. */
export function setWidgetScreenTime(screenTime: WidgetScreenTime): void {
  native?.setScreenTime(JSON.stringify(screenTime));
}
