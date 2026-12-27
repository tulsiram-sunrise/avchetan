import {
  loadScreenTimeSettings,
  PHONE_NEVER_APPS_SETTING,
  saveScreenTimeSettings,
  USAGE_GAP_SETTING,
  usageGapText,
} from '@avchetan/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { androidUsage, launcherApps } from '../../modules/screen-usage';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';

const PHONE_KEY = ['settings', 'screen_time', 'phone'] as const;
const IGNORED_KEY = ['screen_time', 'ignored'] as const;

/**
 * This phone's own screen time (docs/product/phone-screen-time.md §4): the switch, whether the
 * card on Today was answered, and Android's *Usage access*. Coming back from Android's settings
 * reads it again, as every query is when the app returns.
 */
export function usePhoneScreenTime() {
  const { store } = useServices();
  return useQuery({
    queryKey: PHONE_KEY,
    queryFn: async () => {
      const { enabled, offered } = await loadScreenTimeSettings(store);
      return { enabled, offered, access: androidUsage.hasAccess() };
    },
  });
}

/** Turns it on or off through the recorder: on starts from now, off keeps the time until now. */
export function useSetPhoneScreenTime() {
  const { store, usage } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) => {
      await usage.setEnabled(enabled);
      // Either way the person has decided, so Today doesn't ask any more.
      await saveScreenTimeSettings(store, { offered: true });
    },
    onSettled: () => client.invalidateQueries(),
  });
}

/** **Not now** on Today's card. */
export function useDismissScreenTimeOffer() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: () => saveScreenTimeSettings(store, { offered: true }),
    onSettled: () => client.invalidateQueries({ queryKey: PHONE_KEY }),
  });
}

/** *The phone didn't record from 2 March to 9 March*, on those days. */
export function usePhoneGapText(day: string): string | null {
  const { store } = useServices();
  const gap = useQuery({
    queryKey: ['settings', 'screen_time', 'gap'],
    queryFn: () => USAGE_GAP_SETTING.load(store.db),
  });
  return usageGapText(gap.data ?? null, day, appTimeZone());
}

export function useIgnoredApps() {
  const { store } = useServices();
  return useQuery({
    queryKey: IGNORED_KEY,
    queryFn: () => store.repos.screenTime.listIgnoredApps(store.db),
  });
}

export type PhoneApp = { app: string; appName: string };

/** The phone's apps that can be ignored: not the ones it never counts anyway, by name. */
export function usePhoneApps(enabled: boolean) {
  const { store } = useServices();
  return useQuery({
    queryKey: ['native', 'launcher-apps'],
    enabled,
    queryFn: async (): Promise<PhoneApp[]> => {
      const [apps, notCounted, never] = await Promise.all([
        launcherApps(),
        androidUsage.notCounted(),
        PHONE_NEVER_APPS_SETTING.load(store.db),
      ]);
      const skipped = new Set([...notCounted, ...never]);
      return Object.entries(apps)
        .filter(([app]) => !skipped.has(app))
        .map(([app, appName]) => ({ app, appName }))
        .sort((a, b) => a.appName.localeCompare(b.appName));
    },
  });
}
