import {
  type DeviceAppearance,
  loadAppearance,
  saveDeviceAppearance,
  shownScheme,
  shownTheme,
} from '@avchetan/core';
import { type ColorScheme, createLogger, type Theme } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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

/** The theme and light or dark this window shows; Classic in light until the first read. */
export function useShownTheme(): { theme: Theme | undefined; scheme: ColorScheme } {
  const appearance = useAppearance().data;
  const system = useSystemScheme();
  return {
    theme: appearance ? shownTheme(appearance) : undefined,
    scheme: shownScheme(appearance?.mode ?? 'system', system),
  };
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

/** Light or dark as this window shows it: the mode picked in Appearance, or Windows'. */
export function useColorScheme(): ColorScheme {
  return useShownTheme().scheme;
}
