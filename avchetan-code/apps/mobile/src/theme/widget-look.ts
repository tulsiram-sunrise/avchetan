import { type ColorMode, flatten, type Palette } from '@avchetan/shared';
import type { WidgetLook, WidgetRole } from '../../modules/widget-look';

/**
 * The home-screen widget in the theme's colours, yours included (docs/product/new-look.md §5): the raised panel
 * behind, the inset colour for the write bar, text for the date, muted text for the line, hint
 * and pen, the accent circle with the mic in its label colour; in light and dark. With System,
 * Android picks between them as it switches.
 */
export function widgetLook(
  palettes: { light: Palette; dark: Palette },
  mode: ColorMode,
): WidgetLook {
  const light = colours(palettes.light);
  const dark = colours(palettes.dark);
  const look: Partial<WidgetLook> = { mode };
  for (const role of Object.keys(light) as WidgetRole[]) {
    look[`light_${role}`] = light[role];
    look[`dark_${role}`] = dark[role];
  }
  return look as WidgetLook;
}

/** Solid colours: the widget has no page under it, so Mica's see-through panel is laid on its page colour. */
function colours(palette: Palette): Record<WidgetRole, string> {
  const background = hex(flatten(palette.surfaceRaised, palette.surface));
  const accent = hex(flatten(palette.accent, background));
  return {
    background,
    inset: hex(flatten(palette.surfaceSubtle, background)),
    ink: hex(flatten(palette.ink, background)),
    hint: hex(flatten(palette.inkMuted, background)),
    accent,
    onAccent: hex(flatten(palette.onAccent, accent)),
    chart1: hex(flatten(palette.chart[0] ?? palette.accent, background)),
    chart2: hex(flatten(palette.chart[1] ?? palette.accent, background)),
  };
}

function hex({ r, g, b }: { r: number; g: number; b: number }): string {
  return `#${[r, g, b].map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}
