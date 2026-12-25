/**
 * The swatches under each colour in Appearance → Colours (docs/product/new-look.md §6): the
 * theme's own first (picking it goes back to the theme's), then eleven that suit the theme, the
 * same on both apps. Your own colour is never lost: the hex box and Windows' picker take any.
 */
import { fromHsl, type Hsl, mix, toHex, toHsl } from './colour-math';
import { contrastRatio, flatten, type Rgb } from './contrast';
import { type OwnColourRole, SOFT } from './own-colours';
import type { Palette } from './schema';

const COUNT = 11;

/** Eleven hues round the wheel, starting at `from`. */
const hues = (from: number) =>
  Array.from({ length: COUNT }, (_, i) => (from + (i * 360) / COUNT) % 360);

/** What a swatch for `role` has to read on, and how well (WCAG AA, with a little to spare). */
function readsOn(palette: Palette, role: OwnColourRole | 'chart') {
  const page = flatten(palette.surface);
  const card = flatten(palette.surfaceRaised, palette.surface);
  const inset = flatten(palette.surfaceSubtle, palette.surfaceRaised, palette.surface);
  const selected = flatten(palette.accentSoft, palette.surfaceRaised, palette.surface);
  const tiles = (palette.tiles ?? []).map((tile) => flatten(tile));
  if (role === 'chart') return (c: Rgb) => contrastRatio(c, card) >= 3;
  if (role === 'accent') {
    // A new accent brings its own selected row (own-colours.ts).
    return (c: Rgb) => [page, card, mix(card, c, SOFT)].every((b) => contrastRatio(c, b) >= 4.6);
  }
  const backs = [page, card, inset, selected, ...tiles];
  return (c: Rgb) => backs.every((b) => contrastRatio(c, b) >= 4.6);
}

/**
 * `hsl` made darker on a light page, or lighter on a dark one, a step at a time, until it reads;
 * the theme's own text and accent already do, so only a hue that looks brighter (yellow, orange)
 * or dimmer moves.
 */
function readable(hsl: Hsl, reads: (c: Rgb) => boolean, darker: boolean): string {
  for (let l = hsl.l; l >= 0.04 && l <= 0.96; l += darker ? -0.02 : 0.02) {
    const c = fromHsl({ ...hsl, l });
    if (reads(c)) return toHex(c);
  }
  return toHex(fromHsl({ ...hsl, l: darker ? 0.04 : 0.96 }));
}

/** For one of the single colours, or a chart colour (`chart` with its index, 0 to 2). */
export function swatchesFor(
  palette: Palette,
  role: OwnColourRole | 'chart',
  chartIndex = 0,
): string[] {
  const own = role === 'chart' ? (palette.chart[chartIndex] ?? palette.accent) : palette[role];
  const hsl = toHsl(flatten(own, palette.surface));
  const page = toHsl(flatten(palette.surface));
  const darker = page.l > 0.5;
  if (role === 'accent' || role === 'chart') {
    const s = Math.min(Math.max(hsl.s, 0.5), 0.8);
    const reads = readsOn(palette, role);
    return hues(hsl.h + 360 / COUNT).map((h) => readable({ h, s, l: hsl.l }, reads, darker));
  }
  if (role === 'ink' || role === 'inkMuted') {
    const s = role === 'ink' ? 0.25 : 0.2;
    const reads = readsOn(palette, role);
    const tints = hues(hsl.h + 360 / COUNT)
      .slice(1)
      .map((h) => readable({ h, s, l: hsl.l }, reads, darker));
    return [readable({ h: 0, s: 0, l: hsl.l }, reads, darker), ...tints];
  }
  // Pages and panels: near the theme's lightness (white and black can't be tinted), a
  // neutral grey, then gentle tints.
  const l = Math.min(Math.max(hsl.l, 0.08), 0.95);
  const s = l > 0.5 ? 0.45 : 0.25;
  const tints = hues(hsl.h + 360 / COUNT)
    .slice(1)
    .map((h) => toHex(fromHsl({ h, s, l })));
  return [toHex(fromHsl({ h: 0, s: 0, l })), ...tints];
}
