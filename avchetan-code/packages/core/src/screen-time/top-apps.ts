import { displayAppName } from '../context/window-context';
import type { DayScreenTime, ScreenAppTime } from './day';
import { isPhoneApp } from './phone-apps';
import { appKey } from './sessions';

/** Less than this isn't worth a line of its own. */
const MIN_APP_SEC = 60;

/** One app over all its projects, with the name to show. */
export type ScreenTopApp = { app: string; name: string; activeSec: number };

/**
 * The day's `count` most used apps from every device, for the phone's widget
 * (docs/product/phone-screen-time.md §6). An app used on both, such as Slack, is two apps here as
 * on the card; the phone's then says so.
 */
export function topScreenApps(day: DayScreenTime, count: number): ScreenTopApp[] {
  const apps = new Map<string, ScreenAppTime>();
  for (const { app, appName, activeSec } of day.projects.flatMap((project) => project.apps)) {
    const key = appKey(app);
    const sum = apps.get(key)?.activeSec ?? 0;
    apps.set(key, { app, appName, activeSec: sum + activeSec });
  }
  const top = [...apps.values()]
    .filter((app) => app.activeSec >= MIN_APP_SEC)
    .sort((a, b) => b.activeSec - a.activeSec)
    .slice(0, count)
    .map(({ app, appName, activeSec }) => ({ app, name: displayAppName(app, appName), activeSec }));
  const onPc = new Set(top.filter(({ app }) => !isPhoneApp(app)).map(({ name }) => name));
  return top.map((app) =>
    isPhoneApp(app.app) && onPc.has(app.name) ? { ...app, name: `${app.name} (phone)` } : app,
  );
}
