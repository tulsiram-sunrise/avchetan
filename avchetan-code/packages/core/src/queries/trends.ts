import type { ClientStore, TrendFilter } from '@avchetan/db/sqlite';
import type { LocalDate } from '@avchetan/shared';
import { bucketTrend, type TrendRange, type TrendSlot, trendWindow } from '../analysis/trends';

/**
 * Trends (docs/product/finding-and-using-data.md#4-trends), shared by both apps (see
 * `queries/days.ts`). Private entries count: they stay on the device, and its lock hides them.
 */
const local = { includePrivate: true } as const;

/** The metrics that appear in the data (with the filter), most used first. */
export function trendKeysQuery(store: ClientStore, filter: TrendFilter) {
  return {
    queryKey: ['trend-keys', filter] as const,
    queryFn: () => store.trends.trendKeys(store.db, { ...local, ...filter }),
  };
}

/** The bars of a range ending today, with the range before for the change. */
export function trendQuery(
  store: ClientStore,
  key: string | null,
  range: TrendRange,
  today: LocalDate,
  filter: TrendFilter,
) {
  const window = trendWindow(range, today);
  return {
    queryKey: ['trend', key, range, today, filter] as const,
    queryFn: async () => {
      const metric = key ?? '';
      const points = await store.trends.trendPoints(store.db, {
        ...local,
        ...filter,
        key: metric,
        from: window.previous.from,
        to: window.to,
      });
      return { window, trend: bucketTrend(metric, window, points) };
    },
  };
}

/** The activities behind one bar; more than 200 are cut. */
export function trendActivitiesQuery(
  store: ClientStore,
  key: string,
  bar: TrendSlot | null,
  filter: TrendFilter,
) {
  return {
    queryKey: ['trend-activities', key, bar, filter] as const,
    queryFn: () =>
      store.trends.trendActivities(store.db, {
        ...local,
        ...filter,
        key,
        from: bar?.start ?? '',
        to: bar?.end ?? '',
        limit: 200,
      }),
  };
}
