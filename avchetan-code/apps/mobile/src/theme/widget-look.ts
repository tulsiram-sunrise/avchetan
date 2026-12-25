import { type ColorMode, flatten, type Palette, paletteFor, type Theme } from '@avchetan/shared';
import type { WidgetLook } from '../../modules/widget-look';

/**
 * The home-screen widget in the theme's colours (docs/product/new-look.md §5): the raised panel
 * colour behind, muted text for the hint and the accent for the microphone, in light and dark;
 * with System, Android picks between them as it switches.
 */
export function widgetLook(theme: Theme, mode: ColorMode): WidgetLook {
  const light = colours(paletteFor(theme, 'light'));
  const dark = colours(paletteFor(theme, 'dark'));
  return {
    light_background: light.background,
    light_hint: light.hint,
    light_accent: light.accent,
    dark_background: dark.background,
    dark_hint: dark.hint,
    dark_accent: dark.accent,
    mode,
  };
}

/** Solid colours: the widget has no page under it, so Mica's see-through panel is laid on its page colour. */
function colours(palette: Palette) {
  const background = hex(flatten(palette.surfaceRaised, palette.surface));
  return {
    background,
    hint: hex(flatten(palette.inkMuted, background)),
    accent: hex(flatten(palette.accent, background)),
  };
}

function hex({ r, g, b }: { r: number; g: number; b: number }): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}
