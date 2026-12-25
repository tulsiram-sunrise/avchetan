/**
 * WCAG 2.x contrast (docs/product/new-look.md §5). See-through colours (Mica's `rgba()` panels)
 * are laid over what sits behind them before measuring, as the eye sees them.
 */
export type Rgb = { r: number; g: number; b: number };
type Rgba = Rgb & { a: number };

function parse(color: string): Rgba {
  if (color.startsWith('#')) {
    const value = Number.parseInt(color.slice(1), 16);
    return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255, a: 1 };
  }
  const [r = 0, g = 0, b = 0, a = 1] = color
    .slice(color.indexOf('(') + 1, color.indexOf(')'))
    .split(',')
    .map(Number);
  return { r, g, b, a };
}

/** `color` laid over the opaque colours beneath it, the nearest first. */
export function flatten(color: string, ...beneath: string[]): Rgb {
  const top = parse(color);
  if (top.a >= 1 || beneath.length === 0) return { r: top.r, g: top.g, b: top.b };
  const [next = '#ffffff', ...rest] = beneath;
  const under = flatten(next, ...rest);
  const mix = (front: number, back: number) => front * top.a + back * (1 - top.a);
  return { r: mix(top.r, under.r), g: mix(top.g, under.g), b: mix(top.b, under.b) };
}

function channel(value: number): number {
  const s = value / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminance({ r, g, b }: Rgb): number {
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** The contrast ratio of two opaque colours, 1 to 21. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}
