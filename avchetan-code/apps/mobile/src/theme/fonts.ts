import { type FontId, fontFor, type Theme } from '@avchetan/shared';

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

type NavigationFont = { fontFamily: string; fontWeight: string };
type NavigationFonts = Record<'regular' | 'medium' | 'bold' | 'heavy', NavigationFont>;

/**
 * React Navigation's fonts in the theme's: header titles take `bold`, tab labels `medium`. Text
 * gets the text font, titles the heading font; the system font keeps the navigation's own.
 */
export function navigationFonts<T extends NavigationFonts>(theme: Theme, base: T): T {
  const text = familyFor(fontFor(theme.fonts.text, 'phone'));
  const heading = familyFor(fontFor(theme.fonts.heading, 'phone'));
  const pick = (font: NavigationFont, family: string | undefined) =>
    family ? { ...font, fontFamily: family } : font;
  return {
    ...base,
    regular: pick(base.regular, text),
    medium: pick(base.medium, text),
    bold: pick(base.bold, heading),
    heavy: pick(base.heavy, heading),
  };
}
