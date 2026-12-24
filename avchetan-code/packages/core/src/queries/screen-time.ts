import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { summarizeScreenDay } from '../screen-time/day';

/**
 * The Screen time card's query (docs/product/screen-time.md#4-the-screen-time-card): every
 * device's time on `day`, and the next morning's hours for the late time.
 */
export function dayScreenTimeQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'screen_time', day] as const,
    queryFn: async () => {
      const { screenTime } = store.repos;
      const [buckets, blocks] = await Promise.all([
        screenTime.listBuckets(store.db, day, addDays(day, 1)),
        screenTime.listFocusBlocks(store.db, day, day),
      ]);
      const logged = new Set<string>();
      for (const block of blocks) {
        if (!block.activityId) continue;
        const activity = await store.queries.activityById(store.db, block.activityId);
        if (activity && !activity.deletedAt) logged.add(activity.id);
      }
      return summarizeScreenDay(day, buckets, blocks, logged);
    },
  };
}

/**
 * The *last 7 days* offer after **Assign to project**: the unassigned seconds of the app, or of
 * one of its names (ADR-0039).
 */
export function unassignedScreenTimeQuery(
  store: ClientStore,
  app: string,
  today: LocalDate,
  currentHour: number,
  contextName: string | null = null,
) {
  return {
    queryKey: [
      'screen_time',
      'unassigned',
      app.toLowerCase(),
      contextName?.toLowerCase() ?? '',
      today,
      currentHour,
    ] as const,
    queryFn: async () => {
      const rows = await store.repos.screenTime.unassigned(store.db, {
        app,
        contextName,
        from: addDays(today, -6),
        to: today,
        before: { loggedDate: today, hour: currentHour },
      });
      return rows.reduce((sum, row) => sum + row.activeSec, 0);
    },
  };
}
