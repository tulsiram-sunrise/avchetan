/**
 * Small colour sums for your own colours (docs/product/new-look.md §6): mixing two colours and
 * moving one's lightness. Opaque colours only: lay see-through ones over their background first
 * (`flatten`).
 */
import type { Rgb } from './contrast';

export function toHex({ r, g, b }: Rgb): string {
  const two = (v: number) =>
    Math.round(Math.max(0, Math.min(255, v)))
      .toString(16)
      .padStart(2, '0');
  return `#${two(r)}${two(g)}${two(b)}`;
}

/** `a` moved `amount` (0 to 1) of the way towards `b`. */
export function mix(a: Rgb, b: Rgb, amount: number): Rgb {
  const at = (x: number, y: number) => x + (y - x) * amount;
  return { r: at(a.r, b.r), g: at(a.g, b.g), b: at(a.b, b.b) };
}

export type Hsl = { h: number; s: number; l: number };

export function toHsl({ r, g, b }: Rgb): Hsl {
  const [rs, gs, bs] = [r / 255, g / 255, b / 255];
  const max = Math.max(rs, gs, bs);
  const min = Math.min(rs, gs, bs);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return { h: 0, s: 0, l };
  const s = d / (1 - Math.abs(2 * l - 1));
  let h: number;
  if (max === rs) h = ((gs - bs) / d) % 6;
  else if (max === gs) h = (bs - rs) / d + 2;
  else h = (rs - gs) / d + 4;
  return { h: (h * 60 + 360) % 360, s, l };
}

export function fromHsl({ h, s, l }: Hsl): Rgb {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  const sector = Math.floor(h / 60) % 6;
  const [r, g, b] = [
    [c, x, 0],
    [x, c, 0],
    [0, c, x],
    [0, x, c],
    [x, 0, c],
    [c, 0, x],
  ][sector] as [number, number, number];
  return { r: (r + m) * 255, g: (g + m) * 255, b: (b + m) * 255 };
}
