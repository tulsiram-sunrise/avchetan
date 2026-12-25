import {
  type ClientStore,
  definePreference,
  defineSetting,
  defineSettingGroup,
} from '@avchetan/db/sqlite';
import {
  type AppPlatform,
  type ColorMode,
  type ColorScheme,
  colorModeSchema,
  DEFAULT_THEME,
  type Density,
  defaultLayout,
  densitySchema,
  type LayoutId,
  layoutIdSchema,
  type Theme,
  type ThemeId,
  themeFor,
  themeIdSchema,
} from '@avchetan/shared';
import { z } from 'zod';
import { type Colours, loadColours } from './colours';

/**
 * Settings → Appearance (docs/product/new-look.md §1, ADR-0040). The theme follows you to every
 * device; the layout, light or dark, and a device's own theme stay on that device.
 */

/** Synced: the theme every device shows unless it keeps its own. */
export const THEME_PREFERENCE = definePreference('appearance.theme', themeIdSchema, DEFAULT_THEME);

export type DeviceAppearance = {
  /** *Use a different theme here*: this device's theme, or null to follow the synced one. */
  ownTheme: ThemeId | null;
  /** A layout picked here, or null for the theme's own. */
  layout: LayoutId | null;
  mode: ColorMode;
  /** Compact or Comfortable (new-look.md §6): this device only. */
  density: Density;
};

export const DEFAULT_DEVICE_APPEARANCE: DeviceAppearance = {
  ownTheme: null,
  layout: null,
  mode: 'system',
  density: 'comfortable',
};

/**
 * Stored as words, since a setting can't hold null: `follow` (the synced theme) and `theme`
 * (the theme's own layout).
 */
const FOLLOW = 'follow';
const THEMES_OWN = 'theme';

const STORED_SETTINGS = defineSettingGroup<{
  ownTheme: ThemeId | typeof FOLLOW;
  layout: LayoutId | typeof THEMES_OWN;
  mode: ColorMode;
  density: Density;
}>({
  ownTheme: defineSetting('appearance.own_theme', themeIdSchema.or(z.literal(FOLLOW)), FOLLOW),
  layout: defineSetting('appearance.layout', layoutIdSchema.or(z.literal(THEMES_OWN)), THEMES_OWN),
  mode: defineSetting('appearance.mode', colorModeSchema, DEFAULT_DEVICE_APPEARANCE.mode),
  density: defineSetting('appearance.density', densitySchema, DEFAULT_DEVICE_APPEARANCE.density),
});

async function loadDevice(store: ClientStore): Promise<DeviceAppearance> {
  const stored = await STORED_SETTINGS.load(store.db);
  return {
    ownTheme: stored.ownTheme === FOLLOW ? null : stored.ownTheme,
    layout: stored.layout === THEMES_OWN ? null : stored.layout,
    mode: stored.mode,
    density: stored.density,
  };
}

/** Everything Appearance shows, your colours included (./colours.ts). */
export type Appearance = DeviceAppearance & Colours & { syncedTheme: ThemeId };

export async function loadAppearance(store: ClientStore): Promise<Appearance> {
  const [syncedTheme, device, colours] = await Promise.all([
    THEME_PREFERENCE.load(store.db),
    loadDevice(store),
    loadColours(store),
  ]);
  return { ...device, ...colours, syncedTheme };
}

export async function saveDeviceAppearance(
  store: ClientStore,
  changes: Partial<DeviceAppearance>,
): Promise<void> {
  const stored: Parameters<typeof STORED_SETTINGS.save>[1] = {};
  if (changes.ownTheme !== undefined) stored.ownTheme = changes.ownTheme ?? FOLLOW;
  if (changes.layout !== undefined) stored.layout = changes.layout ?? THEMES_OWN;
  if (changes.mode !== undefined) stored.mode = changes.mode;
  if (changes.density !== undefined) stored.density = changes.density;
  await store.write((tx) => STORED_SETTINGS.save(tx, stored, store.clock.now()));
}

/** The theme this device shows. */
export function shownTheme(appearance: Appearance): Theme {
  return themeFor(appearance.ownTheme ?? appearance.syncedTheme);
}

/** The layout this device shows: one picked here, else the theme's own (§1). */
export function shownLayout(appearance: Appearance, platform: AppPlatform): LayoutId {
  return appearance.layout ?? defaultLayout(shownTheme(appearance), platform);
}

/** Light or dark: the mode picked, or the system's when it is System. */
export function shownScheme(mode: ColorMode, systemScheme: ColorScheme): ColorScheme {
  return mode === 'system' ? systemScheme : mode;
}
