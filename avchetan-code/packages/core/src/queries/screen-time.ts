import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { summarizeScreenDay } from '../screen-time/day';
import { appKey } from '../screen-time/sessions';
import { unloggedProjects } from '../screen-time/unlogged';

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

/** Projects with more time on screen than logged that day, for the brief (screen-time-goals.md §2). */
export function unloggedTimeQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'unlogged', day] as const,
    queryFn: async () => {
      const [screen, activities, projects] = await Promise.all([
        dayScreenTimeQuery(store, day).queryFn(),
        store.queries.activitiesOn(store.db, day),
        store.repos.projects.listActive(store.db),
      ]);
      return unloggedProjects(screen, activities, projects);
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

/** Icons by app, as `data:` addresses a picture can show. */
export type AppIcons = Readonly<Record<string, string>>;

/** Every app's icon, from all devices (ADR-0041): one read shared by everything that shows one. */
export function appIconsQuery(store: ClientStore) {
  return {
    queryKey: ['screen_time', 'icons'] as const,
    queryFn: async (): Promise<AppIcons> => {
      const rows = await store.repos.appIcons.list(store.db);
      return Object.fromEntries(
        rows.map((row) => [appKey(row.app), `data:image/png;base64,${row.png}`]),
      );
    },
  };
}

export const appIconOf = (icons: AppIcons, app: string): string | undefined =>
  Object.hasOwn(icons, appKey(app)) ? icons[appKey(app)] : undefined;
