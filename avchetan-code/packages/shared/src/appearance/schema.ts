/**
 * The design tokens every theme is made of (docs/product/new-look.md §5, ADR-0040). One set for
 * the PC, the phone and the phone's widget: the apps turn it into CSS or NativeWind variables.
 */
import { z } from 'zod';

export const THEME_IDS = ['classic', 'calm', 'focus', 'journal', 'bento', 'mica'] as const;
export const themeIdSchema = z.enum(THEME_IDS);
export type ThemeId = z.infer<typeof themeIdSchema>;

/** The navigation frames (§1). On the phone each one is the matching tab bar. */
export const LAYOUT_IDS = ['flat-sidebar', 'grouped-sidebar', 'icon-rail', 'top-tabs'] as const;
export const layoutIdSchema = z.enum(LAYOUT_IDS);
export type LayoutId = z.infer<typeof layoutIdSchema>;

export const COLOR_MODES = ['system', 'light', 'dark'] as const;
export const colorModeSchema = z.enum(COLOR_MODES);
export type ColorMode = z.infer<typeof colorModeSchema>;

/**
 * How close together things sit (docs/product/new-look.md §6), each device: Comfortable is the
 * spacing the themes were drawn with; Compact tightens rows, cards and the gaps between them.
 */
export const DENSITIES = ['comfortable', 'compact'] as const;
export const densitySchema = z.enum(DENSITIES);
export type Density = z.infer<typeof densitySchema>;

/** How much of Comfortable's padding and gaps Compact keeps. */
export function densityScale(density: Density): number {
  return density === 'compact' ? 0.8 : 1;
}

/**
 * Bundled fonts (SIL Open Font Licence), the system font, and Windows 11's own font, which only
 * the PC has: `fontFamily` gives the phone Inter in its place.
 */
export const FONT_IDS = [
  'system',
  'inter',
  'space-grotesk',
  'literata',
  'jetbrains-mono',
  'segoe-variable',
] as const;
export const fontIdSchema = z.enum(FONT_IDS);
export type FontId = z.infer<typeof fontIdSchema>;

/** `#rrggbb`, or `rgba(r,g,b,a)` for Mica's see-through panels. */
const HEX = /^#[0-9a-f]{6}$/i;
const RGBA = /^rgba\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*(0|1|0?\.\d+)\s*\)$/;
export const colorSchema = z
  .string()
  .refine((value) => HEX.test(value) || RGBA.test(value), 'a #rrggbb or rgba() colour');

/** One palette, light or dark. The first nine names are the roles both apps already use. */
export const paletteSchema = z.object({
  surface: colorSchema, // the page
  surfaceRaised: colorSchema, // cards and panels
  surfaceSubtle: colorSchema, // inside a card: inputs, hovered rows
  ink: colorSchema,
  inkMuted: colorSchema,
  line: colorSchema,
  accent: colorSchema,
  ok: colorSchema,
  warn: colorSchema,
  danger: colorSchema,
  accentSoft: colorSchema, // a selected row, the brief's card
  onAccent: colorSchema, // text on an accent background
  onDanger: colorSchema, // text on a danger background (Delete buttons)
  chart: z.array(colorSchema).length(3),
  /** Bento's coloured tiles. */
  tiles: z.array(colorSchema).length(4).optional(),
  /** The soft glow behind Mica's panels where Windows' own Mica isn't available. */
  glow: z.array(colorSchema).length(2).optional(),
  shadow: colorSchema,
});
export type Palette = z.infer<typeof paletteSchema>;

export const themeSchema = z.object({
  id: themeIdSchema,
  name: z.string().min(1),
  /** One line for Settings → Appearance and the setup step. */
  tagline: z.string().min(1),
  fonts: z.object({ text: fontIdSchema, heading: fontIdSchema, numbers: fontIdSchema }),
  shape: z.object({
    radius: z.number().int().min(0).max(32), // cards
    radiusControl: z.number().int().min(0).max(16), // buttons, inputs, chips
    padding: z.number().int().min(8).max(32), // inside a card
    border: z.boolean(), // cards drawn with a line
    shadow: z.boolean(), // cards lifted with a shadow
    iconStroke: z.number().min(1).max(2.5),
  }),
  /** How the shared pages present themselves (§1: never what they hold). */
  pages: z.object({
    today: z.enum(['list', 'cards', 'timeline', 'tiles']),
    column: z.enum(['wide', 'reading']),
    summaryRow: z.boolean(),
  }),
  layout: z.object({ pc: layoutIdSchema, phone: layoutIdSchema }),
  /** Windows' own material behind the PC's main window (ADR-0040, new-look.md §1). */
  material: z.enum(['none', 'mica']),
  light: paletteSchema,
  dark: paletteSchema,
});
export type Theme = z.infer<typeof themeSchema>;
