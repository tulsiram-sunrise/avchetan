/**
 * Your own colours for a theme (docs/product/new-look.md §6, ADR-0040): the accent, background,
 * panels, text, muted text and the three chart colours, light and dark. The rest of the palette
 * is worked out from them here, by one function both apps use.
 */
import { z } from 'zod';
import { fromHsl, mix, toHex, toHsl } from './colour-math';
import { contrastRatio, flatten, type Rgb } from './contrast';
import type { OwnRole } from './readability';
import { type Palette, THEME_IDS, type ThemeId } from './schema';

const HEX = /^#[0-9a-f]{6}$/i;
const hex = z
  .string()
  .regex(HEX)
  .transform((value) => value.toLowerCase());
/** A broken colour (say, typed by hand into a newer device) is dropped, not the whole set. */
const own = hex.optional().catch(undefined);

/** The single colours you can set; `chart` is the three together. */
export const OWN_COLOUR_ROLES = ['accent', 'surface', 'surfaceRaised', 'ink', 'inkMuted'] as const;
export type OwnColourRole = (typeof OWN_COLOUR_ROLES)[number];

export const ownPaletteSchema = z.object({
  accent: own,
  surface: own,
  surfaceRaised: own,
  ink: own,
  inkMuted: own,
  chart: z.tuple([hex, hex, hex]).optional().catch(undefined),
});
/** One theme's light or dark colours you changed; one you didn't is left out. */
export type OwnPalette = z.infer<typeof ownPaletteSchema>;

const themeColours = z
  .object({
    light: ownPaletteSchema.optional().catch(undefined),
    dark: ownPaletteSchema.optional().catch(undefined),
  })
  .optional()
  .catch(undefined);

/**
 * Every theme you changed. Loose, so a theme only a newer device knows passes through when this
 * one saves its own change, and the newer device keeps its colours.
 */
export const ownColoursSchema = z.looseObject(
  Object.fromEntries(THEME_IDS.map((id) => [id, themeColours])) as Record<
    ThemeId,
    typeof themeColours
  >,
);
export type OwnColours = z.infer<typeof ownColoursSchema>;

export function isEmptyPalette(palette: OwnPalette | undefined): boolean {
  return !palette || (OWN_COLOUR_ROLES.every((role) => !palette[role]) && !palette.chart);
}

/** How much of the accent a selected row takes. */
export const SOFT = 0.12;
const BLACK: Rgb = { r: 0, g: 0, b: 0 };
const LABELS = ['#ffffff', '#101418'];

/** The first label colour that reads on `back` (4.5:1), else whichever reads best. */
function labelOn(back: Rgb, preferred: string): string {
  const candidates = [preferred, ...LABELS];
  const readable = candidates.find((c) => contrastRatio(flatten(c), back) >= 4.5);
  if (readable) return readable;
  return candidates.reduce((best, c) =>
    contrastRatio(flatten(c), back) > contrastRatio(flatten(best), back) ? c : best,
  );
}

/**
 * The theme's palette with your colours in it. Roles worked out from yours change only when one
 * they come from did, so a theme keeps its own insets and lines until you touch what they follow.
 */
export function withOwnColours(
  base: Palette,
  yours: OwnPalette | undefined,
  dark: boolean,
): Palette {
  if (!yours || isEmptyPalette(yours)) return base;
  const p: Palette = { ...base, chart: yours.chart ? [...yours.chart] : base.chart };
  for (const role of OWN_COLOUR_ROLES) {
    const value = yours[role];
    if (value) p[role] = value;
  }
  const changed = (...roles: OwnRole[]) => roles.some((role) => yours[role] !== undefined);
  const card = flatten(p.surfaceRaised, p.surface);
  const ink = flatten(p.ink, p.surfaceRaised, p.surface);
  if (changed('surface', 'surfaceRaised'))
    p.surfaceSubtle = toHex(mix(card, BLACK, dark ? 0.2 : 0.06));
  if (changed('surfaceRaised', 'ink')) p.line = toHex(mix(card, ink, dark ? 0.14 : 0.16));
  if (changed('surfaceRaised', 'accent')) {
    p.accentSoft = toHex(mix(card, flatten(p.accent), SOFT));
  }
  if (changed('accent')) p.onAccent = labelOn(flatten(p.accent), base.onAccent);
  return p;
}

/** Your colours for this theme and light or dark, if any. */
export function ownPaletteFor(
  colours: OwnColours | undefined,
  theme: ThemeId,
  dark: boolean,
): OwnPalette | undefined {
  const entry = colours?.[theme];
  return dark ? entry?.dark : entry?.light;
}

/** How bright a colour looks, for comparing two: its contrast with black. */
const brightness = (color: Rgb) => contrastRatio(color, BLACK);

/** `color`'s hue at the brightness of `like`, with at most `maxS` saturation. */
function shadeLike(color: string, like: Rgb, maxS: number): string {
  const hsl = toHsl(flatten(color));
  const at = (l: number) => fromHsl({ h: hsl.h, s: Math.min(hsl.s, maxS), l });
  let [low, high] = [0, 1];
  for (let i = 0; i < 20; i++) {
    const l = (low + high) / 2;
    if (brightness(at(l)) < brightness(like)) low = l;
    else high = l;
  }
  return toHex(at(low));
}

/** `color` made lighter, a step at a time, until `reads` says so (or nearly white). */
function liftUntil(color: string, reads: (next: Rgb) => boolean): string {
  const hsl = toHsl(flatten(color));
  for (let l = hsl.l; l <= 0.95; l += 0.02) {
    const next = fromHsl({ ...hsl, l });
    if (reads(next)) return toHex(next);
  }
  return toHex(fromHsl({ ...hsl, l: 0.95 }));
}

/**
 * *Make dark from light* (§6): dark colours from the light ones you set, as a start you can
 * change. Your hues as bright as the theme's own dark page, panels and text (so its success,
 * warning and danger colours, which stay, still read), then text, the accent and the chart
 * lifted until they read. A colour you didn't set in light stays the theme's own dark one.
 */
export function makeDarkFromLight(light: OwnPalette, themeDark: Palette): OwnPalette {
  const dark: OwnPalette = {};
  if (light.surface) dark.surface = shadeLike(light.surface, flatten(themeDark.surface), 0.3);
  if (light.surfaceRaised) {
    const like = flatten(themeDark.surfaceRaised, themeDark.surface);
    dark.surfaceRaised = shadeLike(light.surfaceRaised, like, 0.25);
  }
  const page = flatten(dark.surface ?? themeDark.surface);
  const card = flatten(
    dark.surfaceRaised ?? themeDark.surfaceRaised,
    dark.surface ?? themeDark.surface,
  );
  const on = (back: Rgb, needed: number) => (c: Rgb) =>
    contrastRatio(c, back) >= needed && contrastRatio(c, page) >= needed;
  if (light.ink) {
    dark.ink = liftUntil(shadeLike(light.ink, flatten(themeDark.ink), 0.2), on(card, 7));
  }
  if (light.inkMuted) {
    const muted = shadeLike(light.inkMuted, flatten(themeDark.inkMuted), 0.15);
    dark.inkMuted = liftUntil(muted, on(card, 4.6));
  }
  if (light.accent) {
    dark.accent = liftUntil(light.accent, (c) => {
      const selected = mix(card, c, SOFT);
      return on(card, 4.6)(c) && contrastRatio(c, selected) >= 4.6;
    });
  }
  if (light.chart) {
    dark.chart = light.chart.map((c) => liftUntil(c, on(card, 3))) as [string, string, string];
  }
  return dark;
}
