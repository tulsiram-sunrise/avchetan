import type { Category, ClientStore } from '@avchetan/db/sqlite';
import {
  firstOfMonth,
  type LocalDate,
  type LocalMonth,
  lastOfMonth,
  type TimeZone,
} from '@avchetan/shared';
import { dayCoverage } from '../routines/coverage';

/**
 * The Days view's queries (docs/product/days-view.md), the same on the PC and the phone: each is
 * a key and the function that reads it, and each app wraps it in its own `useQuery`. Both apps
 * refresh every query on screen after any write or sync, so the keys only need to tell one
 * query's answers apart. `zone` is the zone this device shows days in.
 */

export function dayEntriesQuery(store: ClientStore, day: LocalDate, zone: TimeZone) {
  return {
    queryKey: ['days', 'entries', day, zone] as const,
    queryFn: () => store.queries.dayEntries(store.db, { day, timeZone: zone }),
  };
}

export function dayActivitiesQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'activities', day] as const,
    queryFn: () => store.queries.activitiesOn(store.db, day),
  };
}

export function dayTasksQuery(
  store: ClientStore,
  day: LocalDate,
  today: LocalDate,
  zone: TimeZone,
) {
  return {
    queryKey: ['days', 'tasks', day, today, zone] as const,
    queryFn: () => store.queries.dayTasks(store.db, { day, today, timeZone: zone }),
  };
}

export function monthDotsQuery(store: ClientStore, month: LocalMonth, zone: TimeZone) {
  return {
    queryKey: ['days', 'month', month, zone] as const,
    queryFn: () =>
      store.queries.monthDots(store.db, {
        from: firstOfMonth(month),
        to: lastOfMonth(month),
        timeZone: zone,
      }),
  };
}

/** Every category, following merges, with its name, slug and colour. */
export function resolvedCategoriesQuery(store: ClientStore) {
  return {
    queryKey: ['categories', 'resolved_full'] as const,
    queryFn: async () => {
      const rows = await store.repos.categories.listResolved(store.db);
      return new Map<string, Category>(rows.map(({ id, resolved }) => [id, resolved]));
    },
  };
}

/** How much of a day is accounted for; today's grows as the hours go by. */
export function dayCoverageQuery(
  store: ClientStore,
  day: LocalDate,
  today: LocalDate,
  zone: TimeZone,
) {
  return {
    queryKey: ['days', 'coverage', day, today, zone] as const,
    queryFn: async () => {
      const [activities, routineDays] = await Promise.all([
        store.queries.activitiesOn(store.db, day),
        store.repos.routines.daysOn(store.db, day),
      ]);
      return dayCoverage({
        day,
        today,
        now: store.clock.now(),
        timeZone: zone,
        activities,
        routineDays,
      });
    },
  };
}
