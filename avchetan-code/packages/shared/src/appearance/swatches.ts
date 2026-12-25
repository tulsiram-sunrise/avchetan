/**
 * The swatches under each colour in Appearance → Colours (docs/product/new-look.md §6): the
 * theme's own first (picking it goes back to the theme's), then eleven that suit the theme, the
 * same on both apps. Your own colour is never lost: the hex box and Windows' picker take any.
 */
import { fromHsl, toHex, toHsl } from './colour-math';
import { flatten } from './contrast';
import type { OwnColourRole } from './own-colours';
import type { Palette } from './schema';

const COUNT = 11;

/** Eleven hues round the wheel, starting at `from`. */
const hues = (from: number) =>
  Array.from({ length: COUNT }, (_, i) => (from + (i * 360) / COUNT) % 360);

/** For one of the single colours, or a chart colour (`chart` with its index, 0 to 2). */
export function swatchesFor(
  palette: Palette,
  role: OwnColourRole | 'chart',
  chartIndex = 0,
): string[] {
  const own = role === 'chart' ? (palette.chart[chartIndex] ?? palette.accent) : palette[role];
  const hsl = toHsl(flatten(own, palette.surface));
  const vivid = role === 'accent' || role === 'chart';
  if (vivid) {
    const s = Math.min(Math.max(hsl.s, 0.5), 0.8);
    return hues(hsl.h + 360 / COUNT).map((h) => toHex(fromHsl({ h, s, l: hsl.l })));
  }
  // Pages, panels and text: near the theme's lightness (white and black can't be tinted), a
  // neutral grey, then gentle tints.
  const l = Math.min(Math.max(hsl.l, 0.08), 0.95);
  const s = l > 0.5 ? 0.45 : 0.25;
  const tints = hues(hsl.h + 360 / COUNT)
    .slice(1)
    .map((h) => toHex(fromHsl({ h, s, l })));
  return [toHex(fromHsl({ h: 0, s: 0, l })), ...tints];
}
