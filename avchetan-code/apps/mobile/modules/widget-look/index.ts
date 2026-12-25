import { requireOptionalNativeModule } from 'expo';

/** The widget's colour roles (plugins/capture-widget-parts/resources.js). */
export type WidgetRole = 'background' | 'inset' | 'ink' | 'hint' | 'accent' | 'onAccent';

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

/**
 * The widget's colours and line, and the wallpaper's colour (android/…/WidgetLookModule.kt);
 * absent in tests and on the web.
 */
const native = requireOptionalNativeModule<{
  setLook(look: WidgetLook): void;
  setToday(today: Partial<WidgetToday>): void;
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
