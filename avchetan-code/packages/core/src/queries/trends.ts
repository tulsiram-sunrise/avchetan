import type { ClientStore, TrendFilter } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { bucketTrend, type TrendRange, type TrendSlot, trendWindow } from '../analysis/trends';
import { isScreenTrendKey, screenTrendKeys, screenTrendPoints } from '../screen-time/daily';

/** Screen time has no category or tag of its own: it shows only without a filter. */
const unfiltered = (filter: TrendFilter) => !filter.categoryId && !filter.tagPath;
/** How far back the list of numbers looks for screen time. */
const SCREEN_KEYS_DAYS = 366;

/**
 * Trends (docs/product/finding-and-using-data.md#4-trends), shared by both apps (see
 * `queries/days.ts`). Private entries count: they stay on the device, and its lock hides them.
 */
const local = { includePrivate: true } as const;

/** The metrics that appear in the data (with the filter), most used first. */
export function trendKeysQuery(store: ClientStore, filter: TrendFilter, today: LocalDate) {
  return {
    queryKey: ['trend-keys', filter, today] as const,
    queryFn: async () => {
      const keys = await store.trends.trendKeys(store.db, { ...local, ...filter });
      if (!unfiltered(filter)) return keys;
      // Screen time and late screen time (docs/product/screen-time.md#7), after the logged ones.
      return [...keys, ...(await screenTrendKeys(store, addDays(today, -SCREEN_KEYS_DAYS), today))];
    },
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
      const points =
        isScreenTrendKey(metric) && unfiltered(filter)
          ? await screenTrendPoints(store, metric, window.previous.from, window.to)
          : await store.trends.trendPoints(store.db, {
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
    queryFn: async () =>
      // Screen time comes from the PC's hours, not from activities.
      isScreenTrendKey(key)
        ? []
        : store.trends.trendActivities(store.db, {
            ...local,
            ...filter,
            key,
            from: bar?.start ?? '',
            to: bar?.end ?? '',
            limit: 200,
          }),
  };
}
