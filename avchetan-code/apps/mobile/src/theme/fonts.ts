import type { FontId, Theme } from '@avchetan/shared';

/**
 * The bundled fonts (docs/product/new-look.md §1): put into the app by the `expo-font` plugin in
 * app.json as Android font families, each in a regular and a semibold file, so `font-medium`,
 * `font-semibold` and `font-bold` pick the nearer one. Their family names here must match.
 */

export type FontRole = keyof Theme['fonts'];

const FAMILIES: Partial<Record<FontId, string>> = {
  inter: 'Inter',
  'space-grotesk': 'SpaceGrotesk',
  literata: 'Literata',
  'jetbrains-mono': 'JetBrainsMono',
};

/** The Android family for a font; undefined for the system font. */
export function familyFor(font: FontId): string | undefined {
  return FAMILIES[font];
}

/** The families app.json must declare (fonts.test.ts checks). */
export const BUNDLED_FAMILIES = Object.values(FAMILIES);
