import type { ScreenBucket } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { recognitionWordsOf } from '../context/recognition-words';
import { unassignedScreenTimeQuery } from '../queries/screen-time';
import { runWrite, type WriteContext } from '../writes/actions';
import { summarizeScreenDay } from './day';
import { hideRuleSuggestion, ruleSuggestions, ruleSuggestionText } from './suggestions';

/** Names on the card, in Assign to project and in suggestions (screen-time-projects.md §5). */

const TODAY = '2026-12-18';

const part = (over: { name?: string | null; seconds?: number; app?: string; date?: string }) => ({
  loggedDate: over.date ?? TODAY,
  hour: 9,
  app: over.app ?? 'Code.exe',
  appName: over.app === 'Figma.exe' ? 'Figma' : 'Visual Studio Code',
  projectId: null,
  contextName: over.name ?? null,
  tagPaths: [],
  activeSec: over.seconds ?? 3600,
  switchCount: 1,
  maxStreakSec: 600,
});

async function setup(parts: ReturnType<typeof part>[]) {
  const { store } = await openTestStore({ start: `${TODAY}T20:00:00.000Z` });
  await store.write((tx) => store.repos.screenTime.addTime(tx, parts));
  const context: WriteContext = { store, today: () => TODAY, textSource: 'desktop_text' };
  const project = (name: string) => store.write((tx) => store.repos.projects.create(tx, { name }));
  return { store, context, project };
}

describe('names on the card', () => {
  it('lists each app’s names under it, most first, leaving out time without one', () => {
    const bucket = (contextName: string | null, activeSec: number) =>
      ({
        ...part({ name: contextName, seconds: activeSec }),
        id: `${contextName}`,
      }) as unknown as ScreenBucket;
    const summary = summarizeScreenDay(
      TODAY,
      [bucket('client-site', 600), bucket('avchetan', 1800), bucket(null, 300)],
      [],
      new Set(),
    );
    expect(summary.projects[0]?.apps[0]).toMatchObject({
      activeSec: 2700,
      names: [
        { name: 'avchetan', activeSec: 1800 },
        { name: 'client-site', activeSec: 600 },
      ],
    });
  });
});

describe('Assign to project with a name', () => {
  it('Only "name" adds a word to the project, and moves only that name’s 7 days', async () => {
    const { store, context, project } = await setup([
      part({ name: 'client-site', seconds: 1200 }),
      part({ name: 'avchetan', seconds: 1800 }),
    ]);
    const clientSite = await project('Client site');

    await runWrite(context, 'screen.assignName', {
      contextName: 'client-site',
      projectId: clientSite.id,
    });
    const rules = await store.repos.contextRules.list(store.db);
    expect(recognitionWordsOf(rules, clientSite.id)).toEqual(['client-site']);

    const waiting = await unassignedScreenTimeQuery(store, 'Code.exe', TODAY, 23, 'client-site');
    expect(await waiting.queryFn()).toBe(1200);
    await runWrite(context, 'screen.moveRecent', {
      app: 'Code.exe',
      contextName: 'client-site',
      projectId: clientSite.id,
      today: TODAY,
      currentHour: 23,
    });
    const buckets = await store.repos.screenTime.listBuckets(store.db, TODAY, TODAY);
    expect(buckets.map((b) => [b.contextName, b.projectId]).sort()).toEqual(
      [
        ['avchetan', null],
        ['client-site', clientSite.id],
      ].sort(),
    );
  });
});

describe('suggestions with names', () => {
  it('suggests a name with more than 2 hours, offering a project that looks the same', async () => {
    const { store, project } = await setup([
      part({ name: 'client-site', seconds: 9000 }),
      part({ name: 'avchetan', seconds: 1800 }),
      part({ name: null, seconds: 7300 }),
    ]);
    const clientSite = await project('Client Site');

    const suggested = await ruleSuggestions(store, TODAY);
    expect(suggested.map((s) => [s.contextName, s.activeSec, s.project?.id ?? null])).toEqual([
      // The app's other time: 1800 + 7300 s.
      [null, 9100, null],
      ['client-site', 9000, clientSite.id],
    ]);
    expect(ruleSuggestionText(suggested[1] as (typeof suggested)[number])).toBe(
      'You spent 2 h 30 min in Visual Studio Code on "client-site" in the last 7 days, with no project. Is it Client Site?',
    );
  });

  it('stops for a name after Not this name, or once a word recognises it', async () => {
    const { store, context, project } = await setup([
      part({ name: 'client-site', seconds: 9000 }),
      part({ name: 'side-thing', seconds: 9000 }),
    ]);
    await hideRuleSuggestion(store, 'Code.exe', 'Side-Thing');
    const clientSite = await project('Acme');
    await runWrite(context, 'project.setRecognitionWords', {
      projectId: clientSite.id,
      words: ['client'],
    });

    expect(await ruleSuggestions(store, TODAY)).toEqual([]);
  });
});
