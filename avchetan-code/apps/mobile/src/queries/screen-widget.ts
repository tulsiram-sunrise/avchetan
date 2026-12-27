import { appIconsQuery } from '@avchetan/core';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { useAppLock } from '../services/app-lock';
import { WIDGET_WHILE_LOCKED_SETTING, type WidgetWhileLocked } from '../services/screen-widget';
import { appTimeZone } from '../services/time-zone';
import { updateScreenWidget } from '../services/update-screen-widget';
import { useServices } from '../services-context';
import { useDayScreenTime, useScreenGoals, useToday } from './days';

const LOCKED_KEY = ['settings', WIDGET_WHILE_LOCKED_SETTING.key] as const;

export function useWidgetWhileLocked() {
  const { store } = useServices();
  return useQuery({
    queryKey: LOCKED_KEY,
    queryFn: () => WIDGET_WHILE_LOCKED_SETTING.load(store.db),
  });
}

export function useSetWidgetWhileLocked() {
  const { store } = useServices();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (show: WidgetWhileLocked) =>
      store.write((tx) => WIDGET_WHILE_LOCKED_SETTING.save(tx, show, store.clock.now())),
    onSettled: () => client.invalidateQueries({ queryKey: LOCKED_KEY }),
  });
}

/**
 * Keeps the Screen time widget up to date while the app runs: new time, a goal, a sync, a deleted
 * day, the app lock, its setting or a new day. The background run does the same without a screen.
 */
export function useScreenWidget(): void {
  const { store } = useServices();
  const today = useToday();
  const zone = appTimeZone();
  const { data } = useDayScreenTime(today);
  const { data: icons } = useQuery(appIconsQuery(store));
  const { data: goals } = useScreenGoals(today);
  const { data: whileLocked } = useWidgetWhileLocked();
  const lockOn = useAppLock((state) => state.settings.enabled);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each of these changes what it shows
  useEffect(() => {
    void updateScreenWidget(store);
  }, [store, today, zone, data, icons, goals, whileLocked, lockOn]);
}
