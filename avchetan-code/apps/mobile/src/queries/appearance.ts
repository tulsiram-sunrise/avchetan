import {
  type DeviceAppearance,
  type DeviceColours,
  loadAppearance,
  saveDeviceAppearance,
  saveDeviceColours,
  shownLayout,
  shownPalette,
  shownScheme,
  shownTheme,
} from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import type { ColorMode, ColorScheme, Density, LayoutId, Palette, Theme } from '@avchetan/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { wallpaperAccent } from '../../modules/widget-look';
import { queryClient, refreshAll } from '../query-client';
import { useServices } from '../services-context';
import { useSystemScheme } from '../theme/theme';

/**
 * The phone's appearance (docs/product/new-look.md §1): the synced theme, or this phone's own,
 * its tab bar and light or dark. Refreshed by any write, a theme synced from another device too.
 */

const appearanceQuery = ['settings', 'appearance'] as const;

export function useAppearance() {
  const { store } = useServices();
  return useQuery({ queryKey: appearanceQuery, queryFn: () => loadAppearance(store) });
}

/** Read before the first screen, so the app opens in your theme rather than Classic. */
export async function prefetchAppearance(store: ClientStore): Promise<void> {
  await queryClient.prefetchQuery({
    queryKey: appearanceQuery,
    queryFn: () => loadAppearance(store),
  });
}

/**
 * Android's wallpaper colour (Android 12 and later; null before), read only while this phone
 * follows it, and again each time the app comes back (refreshAll), in case the wallpaper changed.
 */
export function useWallpaperAccent(enabled: boolean) {
  return useQuery({
    queryKey: ['system', 'wallpaper-accent'],
    queryFn: () => wallpaperAccent(),
    enabled,
  });
}

export type ShownAppearance = {
  theme: Theme;
  layout: LayoutId;
  scheme: ColorScheme;
  mode: ColorMode;
  /** Compact or Comfortable, this phone only. */
  density: Density;
  /** The theme's colours with your own in them (docs/product/new-look.md §6), as shown. */
  palette: Palette;
  /** Both, for the widget, which switches with Android's dark theme by itself. */
  palettes: Record<ColorScheme, Palette>;
};

/** The theme, tab bar, light or dark and colours shown; undefined until the first read. */
export function useShownAppearance(): ShownAppearance | undefined {
  const appearance = useAppearance().data;
  const system = useSystemScheme();
  const accent = useWallpaperAccent(appearance?.systemAccent ?? false).data;
  // One object while nothing changes, so the theme and the widget update only after a change.
  return useMemo(() => {
    if (!appearance) return undefined;
    const theme = shownTheme(appearance);
    const scheme = shownScheme(appearance.mode, system);
    const palettes = {
      light: shownPalette(theme, 'light', appearance, accent?.light),
      dark: shownPalette(theme, 'dark', appearance, accent?.dark),
    };
    return {
      theme,
      layout: shownLayout(appearance, 'phone'),
      scheme,
      mode: appearance.mode,
      density: appearance.density,
      palette: palettes[scheme],
      palettes,
    };
  }, [appearance, system, accent]);
}

/** This phone's own colours, or following the wallpaper's colour. */
export function useSaveDeviceColours() {
  const { store } = useServices();
  return useMutation({
    mutationFn: (changes: Partial<DeviceColours>) => saveDeviceColours(store, changes),
    onSuccess: () => refreshAll(),
  });
}

/** This phone's tab bar, light or dark, or own theme. */
export function useSaveDeviceAppearance() {
  const { store } = useServices();
  return useMutation({
    mutationFn: (changes: Partial<DeviceAppearance>) => saveDeviceAppearance(store, changes),
    onSuccess: () => refreshAll(),
  });
}
