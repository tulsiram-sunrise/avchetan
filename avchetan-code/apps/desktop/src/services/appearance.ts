import {
  type ColorScheme,
  type Density,
  densityScale,
  type FontId,
  fontFor,
  type Palette,
  paletteFor,
  type Theme,
} from '@avchetan/shared';

/**
 * Turns a theme into the CSS variables the stylesheet's Tailwind classes read
 * (docs/product/new-look.md §5, ADR-0040). Set on `<html>`, so both windows follow.
 */

/** The bundled fonts' family names, as their @fontsource-variable packages declare them. */
const FONT_STACKS: Record<FontId, string> = {
  system: 'system-ui, "Segoe UI", sans-serif',
  inter: '"Inter Variable", system-ui, sans-serif',
  'space-grotesk': '"Space Grotesk Variable", system-ui, sans-serif',
  literata: '"Literata Variable", Georgia, serif',
  'jetbrains-mono': '"JetBrains Mono Variable", Consolas, monospace',
  'segoe-variable': '"Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
};

/** Windows' own font has a cut drawn for headings. */
const HEADING_STACKS: Partial<Record<FontId, string>> = {
  'segoe-variable': '"Segoe UI Variable Display", "Segoe UI", system-ui, sans-serif',
};

const COLOR_ROLES = [
  ['surface', 'surface'],
  ['surfaceRaised', 'surface-raised'],
  ['surfaceSubtle', 'surface-subtle'],
  ['ink', 'ink'],
  ['inkMuted', 'ink-muted'],
  ['line', 'line'],
  ['accent', 'accent'],
  ['ok', 'ok'],
  ['warn', 'warn'],
  ['danger', 'danger'],
  ['accentSoft', 'accent-soft'],
  ['onAccent', 'on-accent'],
  ['onDanger', 'on-danger'],
] as const satisfies readonly (readonly [keyof Palette, string])[];

/** Colours a theme may lack (Bento's tiles, Mica's glow) fall back to its own panels. */
function listed(
  name: string,
  colors: readonly string[] | undefined,
  count: number,
  fallback: string,
) {
  return Array.from({ length: count }, (_, i) => [
    `--color-${name}-${i + 1}`,
    colors?.[i] ?? fallback,
  ]);
}

/**
 * `palette` is the theme's with your own colours in it (core's `shownPalette`), when there are any.
 * Compact (`density`) shrinks Tailwind's spacing step, which every padding and gap is made of,
 * and the panels' padding.
 */
export function themeVariables(
  theme: Theme,
  scheme: ColorScheme,
  palette: Palette = paletteFor(theme, scheme),
  density: Density = 'comfortable',
): Record<string, string> {
  const text = fontFor(theme.fonts.text, 'pc');
  const heading = fontFor(theme.fonts.heading, 'pc');
  const numbers = fontFor(theme.fonts.numbers, 'pc');
  return Object.fromEntries([
    ...COLOR_ROLES.map(([role, name]) => [`--color-${name}`, palette[role]]),
    ...listed('chart', palette.chart, 3, palette.accent),
    ...listed('tile', palette.tiles, 4, palette.surfaceRaised),
    ...listed('glow', palette.glow, 2, palette.surface),
    ['--shadow-color', palette.shadow],
    ['--font-text', FONT_STACKS[text]],
    ['--font-heading', HEADING_STACKS[heading] ?? FONT_STACKS[heading]],
    ['--font-numbers', FONT_STACKS[numbers]],
    ...shapeVariables(theme, densityScale(density)),
  ]);
}

/**
 * Corners, padding, borders and shadows. `--radius-lg` is Tailwind's `rounded-lg`, which every
 * button, field and small card uses, so it carries the theme's control corner.
 */
function shapeVariables({ shape }: Theme, scale: number): [string, string][] {
  return [
    ['--radius-panel', `${shape.radius}px`],
    ['--radius-lg', `${shape.radiusControl}px`],
    ['--spacing', `${0.25 * scale}rem`],
    ['--spacing-panel', `${Math.round(shape.padding * scale)}px`],
    ['--panel-border', shape.border ? '1px' : '0px'],
    [
      '--shadow-panel',
      shape.shadow ? '0 1px 2px var(--shadow-color), 0 6px 16px var(--shadow-color)' : 'none',
    ],
  ];
}

/** Puts a theme on the page: its variables, and light or dark for scrollbars and controls. */
export function applyTheme(
  root: HTMLElement,
  theme: Theme,
  scheme: ColorScheme,
  palette?: Palette,
  density: Density = 'comfortable',
): void {
  for (const [name, value] of Object.entries(themeVariables(theme, scheme, palette, density))) {
    root.style.setProperty(name, value);
  }
  root.style.colorScheme = scheme;
  root.dataset.theme = theme.id;
  root.dataset.density = density;
}
