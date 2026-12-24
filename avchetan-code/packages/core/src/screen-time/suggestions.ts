import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { z } from 'zod';
import { appMatches } from '../context/rules';
import { displayAppName } from '../context/window-context';
import { type ScreenAppTime, screenDurationText } from './day';
import { appKey } from './sessions';

/**
 * Rule suggestions (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions): an app
 * with more than 2 hours in 7 days and no project gets one suggestion to link it to a project.
 * **Not this app** hides it for good on this device.
 */

export const SUGGEST_AFTER_SEC = 2 * 60 * 60;
export const SUGGEST_DAYS = 7;

/** Apps whose suggestion was dismissed on this device, by lower-case file name. */
export const HIDDEN_SUGGESTIONS_SETTING = defineSetting(
  'screen.suggestions_hidden',
  z.array(z.string()),
  [],
);

/**
 * Apps with more than 2 hours and no project in the 7 days up to `today`, most first. Leaves out
 * apps dismissed here and apps an app-only rule already gives a project (time from before the
 * rule stays unassigned when the person said no to moving it).
 */
export async function ruleSuggestions(
  store: ClientStore,
  today: LocalDate,
): Promise<ScreenAppTime[]> {
  const [buckets, hidden, rules] = await Promise.all([
    store.repos.screenTime.listBuckets(store.db, addDays(today, -(SUGGEST_DAYS - 1)), today),
    HIDDEN_SUGGESTIONS_SETTING.load(store.db),
    store.repos.contextRules.listEnabled(store.db),
  ]);
  const hiddenKeys = new Set(hidden.map(appKey));
  const ruled = rules.filter((rule) => rule.projectId !== null && !rule.titlePattern);
  const apps = new Map<string, ScreenAppTime>();
  for (const bucket of buckets) {
    if (bucket.projectId !== null) continue;
    const key = appKey(bucket.app);
    const app = apps.get(key) ?? { app: bucket.app, appName: bucket.appName, activeSec: 0 };
    app.activeSec += bucket.activeSec;
    apps.set(key, app);
  }
  return [...apps.entries()]
    .filter(
      ([key, app]) =>
        app.activeSec > SUGGEST_AFTER_SEC &&
        !hiddenKeys.has(key) &&
        !ruled.some((rule) => appMatches(rule.appPattern, app.app)),
    )
    .map(([, app]) => app)
    .sort((a, b) => b.activeSec - a.activeSec);
}

/** *You spent 3 h 20 min in Figma in the last 7 days. Link it to a project?* */
export function ruleSuggestionText(app: ScreenAppTime): string {
  return `You spent ${screenDurationText(app.activeSec)} in ${displayAppName(app.app, app.appName)} in the last 7 days. Link it to a project?`;
}

/** **Not this app**: never suggests it again on this device. */
export async function hideRuleSuggestion(store: ClientStore, app: string): Promise<void> {
  await store.write(async (tx) => {
    const hidden = await HIDDEN_SUGGESTIONS_SETTING.load(tx);
    const key = appKey(app);
    if (hidden.includes(key)) return;
    await HIDDEN_SUGGESTIONS_SETTING.save(tx, [...hidden, key], store.clock.now());
  });
}

export function ruleSuggestionsQuery(store: ClientStore, today: LocalDate) {
  return {
    queryKey: ['screen_time', 'suggestions', today] as const,
    queryFn: () => ruleSuggestions(store, today),
  };
}
