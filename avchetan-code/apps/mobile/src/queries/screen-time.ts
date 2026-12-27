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

/**
 * `png` is the icon from Android, for an app on this phone that was ignored before it was ever
 * recorded. It is only shown, not saved: nothing new is kept about an ignored app.
 */
export function useIgnoredApps() {
  const { store } = useServices();
  return useQuery({
    queryKey: IGNORED_KEY,
    queryFn: async () => {
      const rows = await store.repos.screenTime.listIgnoredApps(store.db);
      const icons = await androidUsage.icons(rows.map((row) => row.app));
      return rows.map((row) => ({ ...row, png: icons[row.app] }));
    },
  });
}

/** `png` is its icon from Android; the app may never have been recorded. */
export type PhoneApp = { app: string; appName: string; png: string | undefined };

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
      const shown = Object.entries(apps).filter(([app]) => !skipped.has(app));
      const icons = await androidUsage.icons(shown.map(([app]) => app));
      return shown
        .map(([app, appName]) => ({ app, appName, png: icons[app] }))
        .sort((a, b) => a.appName.localeCompare(b.appName));
    },
  });
}
