import {
  type DeviceAppearance,
  loadAppearance,
  saveDeviceAppearance,
  shownLayout,
  shownScheme,
  shownTheme,
} from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import type { ColorMode, ColorScheme, LayoutId, Theme } from '@avchetan/shared';
import { useMutation, useQuery } from '@tanstack/react-query';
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

/** The theme, tab bar and light or dark shown; undefined until the first read. */
export function useShownAppearance():
  | { theme: Theme; layout: LayoutId; scheme: ColorScheme; mode: ColorMode }
  | undefined {
  const appearance = useAppearance().data;
  const system = useSystemScheme();
  if (!appearance) return undefined;
  return {
    theme: shownTheme(appearance),
    layout: shownLayout(appearance, 'phone'),
    scheme: shownScheme(appearance.mode, system),
    mode: appearance.mode,
  };
}

/** This phone's tab bar, light or dark, or own theme. */
export function useSaveDeviceAppearance() {
  const { store } = useServices();
  return useMutation({
    mutationFn: (changes: Partial<DeviceAppearance>) => saveDeviceAppearance(store, changes),
    onSuccess: () => refreshAll(),
  });
}
