import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { projectScreenText } from '../queries/collections';
import { trendActivitiesQuery, trendKeysQuery, trendQuery } from '../queries/trends';
import { runWrite, type WriteContext } from '../writes/actions';
import { SCREEN_TREND_KEYS, screenDayFacts, screenTrendPoints } from './daily';
import { hideRuleSuggestion, ruleSuggestions, ruleSuggestionText } from './suggestions';

const TODAY = '2026-12-18';

const part = (over: {
  loggedDate?: string;
  hour?: number;
  app?: string;
  seconds?: number;
  projectId?: string | null;
}) => ({
  loggedDate: over.loggedDate ?? TODAY,
  hour: over.hour ?? 10,
  app: over.app ?? 'Figma.exe',
  appName: over.app === 'Code.exe' ? 'Visual Studio Code' : 'Figma',
  projectId: over.projectId ?? null,
  tagPaths: [],
  activeSec: over.seconds ?? 3600,
  switchCount: 1,
  maxStreakSec: 600,
});

async function withTime(parts: ReturnType<typeof part>[]) {
  const { store } = await openTestStore({ start: `${TODAY}T20:00:00.000Z` });
  await store.write((tx) => store.repos.screenTime.addTime(tx, parts));
  return store;
}

describe('screen time per day', () => {
  it('gives trend points in minutes, late time on the evening it started', async () => {
    const store = await withTime([
      part({ loggedDate: '2026-12-16', hour: 10, seconds: 7200 }),
      part({ loggedDate: '2026-12-16', hour: 23, seconds: 1200 }),
      part({ loggedDate: '2026-12-17', hour: 1, seconds: 600 }),
    ]);

    expect(await screenTrendPoints(store, SCREEN_TREND_KEYS.total, '2026-12-16', TODAY)).toEqual([
      { date: '2026-12-16', value: 140 },
      { date: '2026-12-17', value: 10 },
    ]);
    expect(await screenTrendPoints(store, SCREEN_TREND_KEYS.late, '2026-12-16', TODAY)).toEqual([
      { date: '2026-12-16', value: 30 },
    ]);
  });

  it('gives patterns the night before each day', async () => {
    const store = await withTime([
      part({ loggedDate: '2026-12-16', hour: 23, seconds: 2400 }),
      part({ loggedDate: '2026-12-17', hour: 2, seconds: 1200 }),
      part({ loggedDate: '2026-12-17', hour: 10, seconds: 3600 }),
    ]);

    const facts = await screenDayFacts(store, '2026-12-17', TODAY);

    expect(facts.get('2026-12-17')).toEqual({ screenMin: 80, lateMin: 60, focusBlocks: 0 });
    expect(facts.has(TODAY)).toBe(false);
  });

  it('shows in trends without a filter only, with no activities behind a bar', async () => {
    const store = await withTime([part({})]);

    const keys = await trendKeysQuery(store, {}, TODAY).queryFn();
    expect(keys.map((key) => key.key)).toEqual([SCREEN_TREND_KEYS.total]);
    const filtered = await trendKeysQuery(store, { tagPath: 'work' }, TODAY).queryFn();
    expect(filtered).toEqual([]);

    const { trend } = await trendQuery(store, SCREEN_TREND_KEYS.total, '4w', TODAY, {}).queryFn();
    expect(trend.value).toBe(60);
    const bar = { start: TODAY, end: TODAY };
    expect(await trendActivitiesQuery(store, SCREEN_TREND_KEYS.total, bar, {}).queryFn()).toEqual(
      [],
    );
  });
});

describe('rule suggestions', () => {
  it('suggests an app with more than 2 hours and no project in 7 days', async () => {
    const store = await withTime([
      part({ loggedDate: '2026-12-12', seconds: 3600 }),
      part({ seconds: 3601 }),
      // Outside the 7 days, under 2 hours, or with a project: none.
      part({ loggedDate: '2026-12-11', app: 'Code.exe', seconds: 9000 }),
      part({ app: 'Code.exe', seconds: 3600 }),
    ]);

    const suggested = await ruleSuggestions(store, TODAY);

    expect(suggested.map((app) => app.app)).toEqual(['Figma.exe']);
    const [first] = suggested;
    if (!first) throw new Error('expected a suggestion');
    expect(ruleSuggestionText(first)).toBe(
      'You spent 2 h in Figma in the last 7 days. Link it to a project?',
    );
  });

  it('stops after Not this app, or once an app-only rule gives it a project', async () => {
    const store = await withTime([
      part({ seconds: 9000 }),
      part({ app: 'Code.exe', seconds: 9000 }),
    ]);
    const context: WriteContext = { store, today: () => TODAY, textSource: 'desktop_text' };
    const project = await store.write((tx) => store.repos.projects.create(tx, { name: 'Design' }));

    await runWrite(context, 'screen.hideSuggestion', { app: 'FIGMA.EXE' });
    await hideRuleSuggestion(store, 'figma.exe');
    await runWrite(context, 'screen.assignApp', { app: 'Code.exe', projectId: project.id });

    expect(await ruleSuggestions(store, TODAY)).toEqual([]);
  });
});

describe('a project page’s screen time', () => {
  it('says this month and in all, or nothing under a minute', () => {
    expect(projectScreenText({ allSec: 30, sinceSec: 30 })).toBeNull();
    expect(projectScreenText({ allSec: 144000, sinceSec: 21600 })).toBe(
      'screen time: 6 h this month · 40 h in all',
    );
    expect(projectScreenText({ allSec: 7200, sinceSec: 0 })).toBe('screen time: 2 h in all');
  });
});
