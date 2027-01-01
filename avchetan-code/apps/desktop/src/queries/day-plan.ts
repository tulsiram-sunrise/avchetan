import {
  dayPlanQuery,
  PLAN_BREAK_PREFERENCE,
  planMinute,
  planSourceQuery,
  scheduleSourceQuery,
} from '@avchetan/core';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useReducer } from 'react';
import { useServices } from '../services-context';

const MINUTE_MS = 60_000;

/** The break after an item of an hour or more, in minutes; 0 is off. Synced. */
export function usePlanBreak() {
  const { store } = useServices();
  return useQuery({
    queryKey: ['settings', PLAN_BREAK_PREFERENCE.key],
    queryFn: () => PLAN_BREAK_PREFERENCE.load(store.db),
  });
}

/** A day's plan, if it has one, and its routine windows. */
export function useDayPlan(day: string) {
  const { store } = useServices();
  return useQuery(dayPlanQuery(store, day));
}

/** What a new plan for these days starts from. */
export function usePlanSource(days: readonly string[]) {
  const { store } = useServices();
  return useQuery(planSourceQuery(store, days));
}

/** What a regular schedule starts from: the routines there are. */
export function useScheduleSource(today: string) {
  const { store } = useServices();
  return useQuery(scheduleSourceQuery(store, today));
}

/** The minute it is in the plan of `day`, kept up to date: negative before that day. */
export function usePlanMinute(day: string): number {
  const { store, timeZone } = useServices();
  const [, recheck] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    const timer = setInterval(recheck, MINUTE_MS);
    return () => clearInterval(timer);
  }, []);
  return planMinute(store.clock.now(), timeZone.current(), day);
}
