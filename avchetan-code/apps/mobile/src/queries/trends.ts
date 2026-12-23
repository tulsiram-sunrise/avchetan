import {
  type TrendRange,
  type TrendSlot,
  trendActivitiesQuery,
  trendKeysQuery,
  trendQuery,
} from '@avchetan/core';
import type { TrendFilter } from '@avchetan/db/sqlite';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServices } from '../services-context';
import { useToday } from './days';

/** Trends, with core's shared queries (core `queries/trends.ts`). */

export function useTrendKeys(filter: TrendFilter) {
  const { store } = useServices();
  const today = useToday();
  return useQuery({ ...trendKeysQuery(store, filter, today), placeholderData: keepPreviousData });
}

export function useTrend(key: string | null, range: TrendRange, filter: TrendFilter) {
  const { store } = useServices();
  const today = useToday();
  return useQuery({
    ...trendQuery(store, key, range, today, filter),
    enabled: key !== null,
    placeholderData: keepPreviousData,
  });
}

export function useTrendActivities(key: string, bar: TrendSlot | null, filter: TrendFilter) {
  const { store } = useServices();
  return useQuery({
    ...trendActivitiesQuery(store, key, bar, filter),
    enabled: bar !== null,
  });
}
