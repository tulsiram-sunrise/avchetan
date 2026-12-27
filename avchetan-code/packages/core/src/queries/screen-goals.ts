import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { displayAppName } from '../context/window-context';
import type { ScreenAppTime } from '../screen-time/day';
import { screenGoalProgress } from '../screen-time/goals';
import { isPhoneApp } from '../screen-time/phone-apps';
import { appKey } from '../screen-time/sessions';

/** Every goal this version can show, with its progress on `day` (screen-time-goals.md §1). */
export function screenGoalsQuery(store: ClientStore, day: LocalDate) {
  return {
    queryKey: ['days', 'screen_goals', day] as const,
    queryFn: async () => {
      const [goals, buckets, projects] = await Promise.all([
        store.repos.screenGoals.list(store.db),
        store.repos.screenTime.listBuckets(store.db, day, day),
        store.repos.projects.listActive(store.db),
      ]);
      return screenGoalProgress(day, goals, buckets, projects);
    },
  };
}

const GOAL_APP_DAYS = 30;

/** An app a goal can be about; `label` says when it is the phone's. */
export type GoalApp = { app: string; appName: string; label: string };

/** The apps used on any device in the last 30 days, most used first, for the goal form. */
export function goalAppsQuery(store: ClientStore, today: LocalDate) {
  return {
    queryKey: ['screen_time', 'goal_apps', today] as const,
    queryFn: async (): Promise<GoalApp[]> => {
      const from = addDays(today, 1 - GOAL_APP_DAYS);
      const apps = new Map<string, ScreenAppTime>();
      for (const { app, appName, activeSec } of await store.repos.screenTime.listBuckets(
        store.db,
        from,
        today,
      )) {
        const sum = apps.get(appKey(app))?.activeSec ?? 0;
        apps.set(appKey(app), { app, appName, activeSec: sum + activeSec });
      }
      return [...apps.values()]
        .sort((a, b) => b.activeSec - a.activeSec)
        .map(({ app, appName }) => {
          const name = displayAppName(app, appName);
          return { app, appName, label: isPhoneApp(app) ? `${name} (phone)` : name };
        });
    },
  };
}
