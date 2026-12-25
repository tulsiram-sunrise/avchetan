import type { Palette } from '@avchetan/shared';

/** The palette's colours as the variables tailwind.config.js names (`--surface`, `--chart1`). */
export function paletteVariables(palette: Palette): Record<string, string> {
  const variables: Record<string, string> = {};
  for (const [name, value] of Object.entries(palette)) {
    if (typeof value === 'string') variables[`--${name}`] = value;
  }
  palette.chart.forEach((color, i) => {
    variables[`--chart${i + 1}`] = color;
  });
  for (let i = 0; i < 4; i++) {
    variables[`--tile${i + 1}`] = palette.tiles?.[i] ?? palette.surfaceRaised;
  }
  return variables;
}
