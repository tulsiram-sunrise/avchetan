/** The six themes (docs/product/new-look.md §1), checked against the schema when loaded. */
import type { ColorScheme } from '../category-colors';
import {
  type FontId,
  type LayoutId,
  type Palette,
  type Theme,
  type ThemeId,
  themeIdSchema,
  themeSchema,
} from './schema';
import { bento } from './themes/bento';
import { calm } from './themes/calm';
import { classic } from './themes/classic';
import { focus } from './themes/focus';
import { journal } from './themes/journal';
import { mica } from './themes/mica';

export const THEMES: Readonly<Record<ThemeId, Theme>> = Object.freeze({
  classic: themeSchema.parse(classic),
  calm: themeSchema.parse(calm),
  focus: themeSchema.parse(focus),
  journal: themeSchema.parse(journal),
  bento: themeSchema.parse(bento),
  mica: themeSchema.parse(mica),
});

/** The theme after updating and the one preselected in setup (R39, R42). */
export const DEFAULT_THEME: ThemeId = 'classic';

/** A stored or synced theme name; anything unknown (say, from a newer device) gives the default. */
export function themeFor(value: unknown): Theme {
  const id = themeIdSchema.safeParse(value);
  return THEMES[id.success ? id.data : DEFAULT_THEME];
}

export function paletteFor(theme: Theme, scheme: ColorScheme): Palette {
  return scheme === 'dark' ? theme.dark : theme.light;
}

export type AppPlatform = 'pc' | 'phone';

export function defaultLayout(theme: Theme, platform: AppPlatform): LayoutId {
  return theme.layout[platform];
}

/** Windows 11's own font exists only on the PC; the phone gets Inter in its place. */
export function fontFor(font: FontId, platform: AppPlatform): FontId {
  return font === 'segoe-variable' && platform === 'phone' ? 'inter' : font;
}
