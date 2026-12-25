import {
  type DeviceAppearance,
  type DeviceColours,
  loadAppearance,
  saveDeviceAppearance,
  saveDeviceColours,
  shownPalette,
  shownScheme,
  shownTheme,
} from '@avchetan/core';
import {
  type ColorScheme,
  createLogger,
  type Density,
  type Palette,
  type Theme,
} from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { emitAppEvent } from '../native/events';
import { useServices } from '../services-context';
import { useSystemScheme } from '../use-color-scheme';

const log = createLogger('queries');

/**
 * Keyed by `settings` (this device's choices) and refreshed by any write, a synced theme from
 * another device included (useRefreshAfterWrites).
 */
const appearanceQuery = ['settings', 'appearance'] as const;

export function useAppearance() {
  const { store } = useServices();
  return useQuery({ queryKey: appearanceQuery, queryFn: () => loadAppearance(store) });
}

/**
 * Windows' accent colour, read only while this PC follows it, and again whenever a window comes
 * to the front (it may have been changed in Windows' Settings meanwhile).
 */
export function useSystemAccent(enabled: boolean) {
  const { platform } = useServices();
  return useQuery({
    queryKey: ['system', 'accent'],
    queryFn: () => platform.shell.systemAccent(),
    enabled,
    staleTime: 0,
    refetchOnWindowFocus: 'always',
  });
}

export type ShownTheme = {
  theme: Theme | undefined;
  scheme: ColorScheme;
  /** The theme's colours with your own in it (docs/product/new-look.md §6). */
  palette: Palette | undefined;
  /** Compact or Comfortable, this PC only. */
  density: Density;
};

/** The theme, light or dark and colours this window shows; Classic in light until the first read. */
export function useShownTheme(): ShownTheme {
  const appearance = useAppearance().data;
  const system = useSystemScheme();
  const accent = useSystemAccent(appearance?.systemAccent ?? false).data?.[
    shownScheme(appearance?.mode ?? 'system', system)
  ];
  // One object while nothing changes, so the windows re-apply the theme only after a change.
  return useMemo(() => {
    const theme = appearance ? shownTheme(appearance) : undefined;
    const scheme = shownScheme(appearance?.mode ?? 'system', system);
    const palette =
      theme && appearance ? shownPalette(theme, scheme, appearance, accent) : undefined;
    return { theme, scheme, palette, density: appearance?.density ?? 'comfortable' };
  }, [appearance, system, accent]);
}

/** This device's layout, mode or own theme; the other window hears about it. */
export function useSaveDeviceAppearance() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<DeviceAppearance>) => saveDeviceAppearance(store, changes),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: appearanceQuery });
      emitAppEvent('logs:changed', { tables: ['settings'] }).catch(() =>
        log.warn('could not announce setting change'),
      );
    },
  });
}

/** This device's own colours, or following Windows' accent; the other window hears about it. */
export function useSaveDeviceColours() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: Partial<DeviceColours>) => saveDeviceColours(store, changes),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: appearanceQuery });
      emitAppEvent('logs:changed', { tables: ['settings'] }).catch(() =>
        log.warn('could not announce setting change'),
      );
    },
  });
}

/** Light or dark as this window shows it: the mode picked in Appearance, or Windows'. */
export function useColorScheme(): ColorScheme {
  return useShownTheme().scheme;
}
