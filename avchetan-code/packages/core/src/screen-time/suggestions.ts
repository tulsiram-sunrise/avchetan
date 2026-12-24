import { type ClientStore, defineSetting } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { z } from 'zod';
import { isRecognitionRule } from '../context/recognition-words';
import { appMatches } from '../context/rules';
import { displayAppName } from '../context/window-context';
import { type ScreenAppTime, type ScreenNameTime, screenDurationText } from './day';
import { appKey } from './sessions';

/**
 * Rule suggestions (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions): an app
 * with more than 2 hours in 7 days and no project gets one suggestion to link it to a project.
 * **Not this app** hides it for good on this device.
 */

export const SUGGEST_AFTER_SEC = 2 * 60 * 60;
export const SUGGEST_DAYS = 7;

/** Dismissed on this device: lower-case file names, or `app|name` for a name. */
export const HIDDEN_SUGGESTIONS_SETTING = defineSetting(
  'screen.suggestions_hidden',
  z.array(z.string()),
  [],
);

/** A suggestion: an app, or one of its names (ADR-0039), and a project whose name looks the same. */
export type ScreenSuggestion = ScreenAppTime & {
  contextName: string | null;
  project: { id: string; name: string } | null;
};

const suggestionKey = (app: string, contextName: string | null) =>
  contextName ? `${appKey(app)}|${contextName.toLowerCase()}` : appKey(app);

/** "Client-Site", "client site" and "client_site" look the same. */
const looksSame = (a: string, b: string) => {
  const plain = (text: string) => text.toLowerCase().replace(/[\s_.-]+/g, '');
  return plain(a) !== '' && plain(a) === plain(b);
};

/**
 * Time with no project in the 7 days up to `today`, most first: a name of an app with more than 2
 * hours (screen-time-projects.md §5), offering a project whose name looks the same, then an app
 * whose other time has more than 2 hours. Leaves out what was dismissed here, apps an app-only
 * rule already gives a project, and names a project's word already recognises (time from before
 * the rule stays unassigned when the person said no to moving it).
 */
export async function ruleSuggestions(
  store: ClientStore,
  today: LocalDate,
): Promise<ScreenSuggestion[]> {
  const [buckets, hidden, rules, projects] = await Promise.all([
    store.repos.screenTime.listBuckets(store.db, addDays(today, -(SUGGEST_DAYS - 1)), today),
    HIDDEN_SUGGESTIONS_SETTING.load(store.db),
    store.repos.contextRules.listEnabled(store.db),
    store.repos.projects.listActive(store.db),
  ]);
  const hiddenKeys = new Set(hidden);
  const ruled = rules.filter((rule) => rule.projectId !== null && !rule.titlePattern);
  const words = rules
    .filter(isRecognitionRule)
    .map((rule) => rule.titlePattern?.trim().toLowerCase() ?? '');
  const apps = new Map<string, ScreenAppTime & { names: Map<string, ScreenNameTime> }>();
  for (const bucket of buckets) {
    if (bucket.projectId !== null) continue;
    const key = appKey(bucket.app);
    const app = apps.get(key) ?? {
      app: bucket.app,
      appName: bucket.appName,
      activeSec: 0,
      names: new Map<string, ScreenNameTime>(),
    };
    app.activeSec += bucket.activeSec;
    apps.set(key, app);
    if (!bucket.contextName) continue;
    const nameKey = bucket.contextName.toLowerCase();
    const name = app.names.get(nameKey) ?? { name: bucket.contextName, activeSec: 0 };
    name.activeSec += bucket.activeSec;
    app.names.set(nameKey, name);
  }
  const out: ScreenSuggestion[] = [];
  for (const [key, { names, ...app }] of apps) {
    let rest = app.activeSec;
    for (const { name, activeSec } of names.values()) {
      if (activeSec <= SUGGEST_AFTER_SEC) continue;
      rest -= activeSec;
      const recognised = words.some((word) => name.toLowerCase().includes(word));
      if (recognised || hiddenKeys.has(suggestionKey(app.app, name))) continue;
      const match = projects.find((project) => looksSame(project.name, name));
      out.push({
        ...app,
        activeSec,
        contextName: name,
        project: match ? { id: match.id, name: match.name } : null,
      });
    }
    const appRuled = ruled.some((rule) => appMatches(rule.appPattern, app.app));
    if (rest > SUGGEST_AFTER_SEC && !hiddenKeys.has(key) && !appRuled) {
      out.push({ ...app, activeSec: rest, contextName: null, project: null });
    }
  }
  return out.sort((a, b) => b.activeSec - a.activeSec);
}

/**
 * *You spent 3 h 20 min in Figma in the last 7 days. Link it to a project?*, or for a name
 * *… in Visual Studio Code on "client-site" …*, asking about a project whose name looks the same.
 */
export function ruleSuggestionText(suggestion: ScreenSuggestion): string {
  const app = displayAppName(suggestion.app, suggestion.appName);
  const time = screenDurationText(suggestion.activeSec);
  if (!suggestion.contextName) {
    return `You spent ${time} in ${app} in the last 7 days. Link it to a project?`;
  }
  const ask = suggestion.project ? `Is it ${suggestion.project.name}?` : 'Link it to a project?';
  return `You spent ${time} in ${app} on "${suggestion.contextName}" in the last 7 days, with no project. ${ask}`;
}

/** **Not this app** (or **Not this name**): never suggests it again on this device. */
export async function hideRuleSuggestion(
  store: ClientStore,
  app: string,
  contextName: string | null = null,
): Promise<void> {
  await store.write(async (tx) => {
    const hidden = await HIDDEN_SUGGESTIONS_SETTING.load(tx);
    const key = suggestionKey(app, contextName);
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
