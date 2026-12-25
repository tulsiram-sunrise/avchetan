import { type Density, densityScale, type Palette, type Theme } from '@avchetan/shared';
import type { ViewStyle } from 'react-native';

/**
 * A theme's shapes on the phone (docs/product/new-look.md §1), as `panel` is on the PC: the
 * card corner, padding, line and shadow come from the theme, the colours from its palette.
 */

/** A card: the theme's corner, padding, line and shadow, on the raised panel colour. */
export function panelStyle(
  theme: Theme,
  palette: Palette,
  background?: string,
  density: Density = 'comfortable',
): ViewStyle {
  const { radius, padding, border, shadow } = theme.shape;
  return {
    borderRadius: radius,
    padding: Math.round(padding * densityScale(density)),
    backgroundColor: background ?? palette.surfaceRaised,
    borderWidth: border ? 1 : 0,
    borderColor: palette.line,
    // Android draws elevation in the shadow colour (API 28+); older phones in grey.
    ...(shadow ? { elevation: 2, shadowColor: palette.shadow } : {}),
  };
}

/** The variables tailwind.config.js names for shapes: `rounded-lg` is the control corner. */
export function shapeVariables(theme: Theme): Record<string, number> {
  return { '--radius-control': theme.shape.radiusControl };
}

/** The padding, margin and gap steps tailwind.config.js makes variables of. */
export const SPACED_STEPS = [0.5, 1, 1.5, 2, 2.5, 3, 4, 5, 6, 8] as const;

/** NativeWind's rem, in dp: one Tailwind step is a quarter of it. */
const REM = 14;

/** Padding, margins and gaps: Comfortable's are Tailwind's own, Compact's tighter. */
export function spacingVariables(density: Density): Record<string, number> {
  const scale = densityScale(density);
  return Object.fromEntries(
    SPACED_STEPS.map((step) => [
      `--space-${String(step).replace('.', '_')}`,
      Math.round(step * (REM / 4) * scale * 100) / 100,
    ]),
  );
}

/** The least height of a row you tap, Android's touch target, in every density. */
export const TOUCH_TARGET = 48;

/** Bento's coloured tile for a place in a row; the raised panel colour in other themes. */
export function tileColor(palette: Palette, index: number): string {
  return palette.tiles?.[index % 4] ?? palette.surfaceRaised;
}
