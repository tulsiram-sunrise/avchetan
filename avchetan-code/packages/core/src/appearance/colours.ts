import {
  type ClientStore,
  definePreference,
  defineSetting,
  defineSettingGroup,
} from '@avchetan/db/sqlite';
import {
  type ColorScheme,
  isEmptyPalette,
  type OwnColours,
  type OwnPalette,
  ownColoursSchema,
  ownPaletteFor,
  type Palette,
  paletteFor,
  type Theme,
  type ThemeId,
  withOwnColours,
} from '@avchetan/shared';
import { z } from 'zod';

/**
 * Your own colours (docs/product/new-look.md §6, ADR-0040). They follow you to every device
 * unless one keeps its own (*Use different colours here*); following the system's accent is
 * each device's choice.
 */

/** Synced: the colours you changed, per theme, light and dark. */
export const COLOURS_PREFERENCE = definePreference('appearance.colours', ownColoursSchema, {});

export type DeviceColours = {
  /** *Use different colours here*: this device's own colours, or null to follow the synced. */
  ownColours: OwnColours | null;
  /** *Follow Windows' accent colour* (or Android's wallpaper colour): this device only. */
  systemAccent: boolean;
};

export type Colours = DeviceColours & { syncedColours: OwnColours };

/** Stored as a word, since a setting can't hold null. */
const FOLLOW = 'follow';

const STORED = defineSettingGroup<{
  ownColours: OwnColours | typeof FOLLOW;
  systemAccent: boolean;
}>({
  ownColours: defineSetting(
    'appearance.own_colours',
    ownColoursSchema.or(z.literal(FOLLOW)),
    FOLLOW,
  ),
  systemAccent: defineSetting('appearance.system_accent', z.boolean(), false),
});

export async function loadColours(store: ClientStore): Promise<Colours> {
  const [syncedColours, stored] = await Promise.all([
    COLOURS_PREFERENCE.load(store.db),
    STORED.load(store.db),
  ]);
  return {
    syncedColours,
    ownColours: stored.ownColours === FOLLOW ? null : stored.ownColours,
    systemAccent: stored.systemAccent,
  };
}

export async function saveDeviceColours(
  store: ClientStore,
  changes: Partial<DeviceColours>,
): Promise<void> {
  const stored: Parameters<typeof STORED.save>[1] = {};
  if (changes.ownColours !== undefined) stored.ownColours = changes.ownColours ?? FOLLOW;
  if (changes.systemAccent !== undefined) stored.systemAccent = changes.systemAccent;
  await store.write((tx) => STORED.save(tx, stored, store.clock.now()));
}

/** The colours this device shows: its own when it keeps them, else the synced ones. */
export function shownColours(colours: Colours): OwnColours {
  return colours.ownColours ?? colours.syncedColours;
}

/**
 * `colours` with one theme's light or dark colours set, or cleared with undefined (*Reset to
 * default*). A theme with nothing left is taken out.
 */
export function withThemeColours(
  colours: OwnColours,
  theme: ThemeId,
  dark: boolean,
  palette: OwnPalette | undefined,
): OwnColours {
  const entry = { ...colours[theme], [dark ? 'dark' : 'light']: palette };
  const next: OwnColours = { ...colours, [theme]: entry };
  if (isEmptyPalette(entry.light) && isEmptyPalette(entry.dark)) delete next[theme];
  return next;
}

/**
 * The palette this device draws with: the theme's, your colours in it, and the system's accent
 * when this device follows it and has one (`systemAccent`, a `#rrggbb` the app read).
 */
export function shownPalette(
  theme: Theme,
  scheme: ColorScheme,
  colours: Colours,
  systemAccent?: string | null,
): Palette {
  const dark = scheme === 'dark';
  let own = ownPaletteFor(shownColours(colours), theme.id, dark);
  if (colours.systemAccent && systemAccent) own = { ...own, accent: systemAccent.toLowerCase() };
  return withOwnColours(paletteFor(theme, scheme), own, dark);
}
