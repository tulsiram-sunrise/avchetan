import {
  dayActivitiesQuery,
  dayCoverageQuery,
  dayEntriesQuery,
  dayScreenTimeQuery,
  dayTasksQuery,
  goalAppsQuery,
  monthDotsQuery,
  resolvedCategoriesQuery,
  ruleSuggestionsQuery,
  screenGoalsQuery,
  unassignedScreenTimeQuery,
} from '@avchetan/core';
import {
  DAY_COVERAGE_SETTING,
  loadDayCoverage,
  loadOverdueOpen,
  OVERDUE_OPEN_SETTING,
  saveDayCoverage,
  saveOverdueOpen,
} from '@avchetan/db/sqlite';
import { type LocalMonth, localDate, msUntilNextDay } from '@avchetan/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useReducer } from 'react';
import { AppState } from 'react-native';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';
import { useTimeZoneChoice } from './time-zone';

/** Days view queries (docs/product/days-view.md). Every write refreshes all queries here. */

/**
 * Today's local date from the store's clock. Moves on by itself at midnight, and when the app
 * comes back to the front (a timer doesn't run while the phone sleeps).
 */
export function useToday(): string {
  const { store } = useServices();
  // Read so a new choice in More → Time zone draws today again.
  useTimeZoneChoice();
  const zone = appTimeZone();
  const today = localDate(store.clock.now(), zone);
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: each new day sets the next timer
  useEffect(() => {
    // A second past midnight, so the clock is surely on the new day.
    const timer = setTimeout(recheck, msUntilNextDay(store.clock.now(), zone) + 1000);
    const watch = AppState.addEventListener('change', (state) => {
      if (state === 'active') recheck();
    });
    return () => {
      clearTimeout(timer);
      watch.remove();
    };
  }, [store, zone, today]);
  return today;
}

export function useDayEntries(day: string) {
  const { store } = useServices();
  const zone = appTimeZone();
  return useQuery(dayEntriesQuery(store, day, zone));
}

export function useDayActivities(day: string) {
  const { store } = useServices();
  return useQuery(dayActivitiesQuery(store, day));
}

export function useDayTasks(day: string, today: string) {
  const { store } = useServices();
  const zone = appTimeZone();
  return useQuery(dayTasksQuery(store, day, today, zone));
}

export function useMonthDots(month: LocalMonth) {
  const { store } = useServices();
  const zone = appTimeZone();
  return useQuery({
    ...monthDotsQuery(store, month, zone),
    placeholderData: (previous) => previous,
  });
}

/** Every category, following merges, with its name, slug and colour. */
export function useResolvedCategories() {
  const { store } = useServices();
  return useQuery(resolvedCategoriesQuery(store));
}

const overdueOpenQuery = ['settings', OVERDUE_OPEN_SETTING.key] as const;

/** Whether today's overdue tasks were left open; closed until opened (one line). */
export function useOverdueOpen() {
  const { store } = useServices();
  return useQuery({ queryKey: overdueOpenQuery, queryFn: () => loadOverdueOpen(store.db) });
}

export function useSetOverdueOpen() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (open: boolean) =>
      store.write((tx) => saveOverdueOpen(tx, open, store.clock.now())),
    onMutate: (open) => queryClient.setQueryData(overdueOpenQuery, open),
    onSettled: () => queryClient.invalidateQueries({ queryKey: overdueOpenQuery }),
  });
}

const dayCoverageOnQuery = ['settings', DAY_COVERAGE_SETTING.key] as const;

/** Whether Days shows day coverage; off until turned on, per device. */
export function useDayCoverageOn() {
  const { store } = useServices();
  return useQuery({ queryKey: dayCoverageOnQuery, queryFn: () => loadDayCoverage(store.db) });
}

export function useSetDayCoverageOn() {
  const { store } = useServices();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (on: boolean) => store.write((tx) => saveDayCoverage(tx, on, store.clock.now())),
    onMutate: (on) => queryClient.setQueryData(dayCoverageOnQuery, on),
    onSettled: () => queryClient.invalidateQueries({ queryKey: dayCoverageOnQuery }),
  });
}

/** How much of a day is accounted for; today's grows as the hours go by. */
export function useDayCoverage(day: string, today: string, enabled: boolean) {
  const { store } = useServices();
  const zone = appTimeZone();
  return useQuery({
    ...dayCoverageQuery(store, day, today, zone),
    enabled,
    refetchInterval: day === today ? 5 * 60_000 : false,
  });
}

/** The PC's screen time on `day`, synced (docs/product/screen-time.md#4-the-screen-time-card). */
export function useDayScreenTime(day: string) {
  const { store } = useServices();
  return useQuery(dayScreenTimeQuery(store, day));
}

/** Every screen time goal with its progress on `day` (screen-time-goals.md §1). */
export function useScreenGoals(day: string) {
  const { store } = useServices();
  return useQuery(screenGoalsQuery(store, day));
}

/** The apps a goal can be about, read while the form asks for one. */
export function useGoalApps(today: string, enabled: boolean) {
  const { store } = useServices();
  return useQuery({ ...goalAppsQuery(store, today), enabled });
}

/** For *Also give the last 7 days…?*: the app's unassigned time before the current hour. */
/** `contextName`: only that name's time (ADR-0039); null, the whole app. */
export function useUnassignedScreenTime(
  app: string | null,
  today: string,
  currentHour: number,
  contextName: string | null = null,
) {
  const { store } = useServices();
  return useQuery({
    ...unassignedScreenTimeQuery(store, app ?? '', today, currentHour, contextName),
    enabled: app !== null,
  });
}

/** Apps with over 2 hours and no project in the last 7 days, for *Link it to a project?* PC browsers ask only on the PC. */
export function useRuleSuggestions(today: string) {
  const { store } = useServices();
  return useQuery(ruleSuggestionsQuery(store, today));
}
