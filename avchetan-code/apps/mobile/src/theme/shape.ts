import type { Palette, Theme } from '@avchetan/shared';
import type { ViewStyle } from 'react-native';

/**
 * A theme's shapes on the phone (docs/product/new-look.md §1), as `panel` is on the PC: the
 * card corner, padding, line and shadow come from the theme, the colours from its palette.
 */

/** A card: the theme's corner, padding, line and shadow, on the raised panel colour. */
export function panelStyle(theme: Theme, palette: Palette, background?: string): ViewStyle {
  const { radius, padding, border, shadow } = theme.shape;
  return {
    borderRadius: radius,
    padding,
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

/** Bento's coloured tile for a place in a row; the raised panel colour in other themes. */
export function tileColor(palette: Palette, index: number): string {
  return palette.tiles?.[index % 4] ?? palette.surfaceRaised;
}
