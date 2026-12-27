import type { ScreenTimeAdd } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteContext } from '../writes/actions';
import { saveScreenTimeSettings } from './settings';
import { SITE_TIME_SETTING } from './site-time';
import { ruleSuggestions, ruleSuggestionText } from './suggestions';

const TODAY = '2026-12-18';
const PC = { browsers: true };

const part = (hour: number, activeSec: number, app = 'msedge.exe'): ScreenTimeAdd => ({
  loggedDate: TODAY,
  hour,
  app,
  appName: 'Microsoft Edge',
  projectId: null,
  tagPaths: [],
  activeSec,
  switchCount: 1,
  maxStreakSec: 60,
});
const site = (name: string, hour: number, activeSec: number) => ({
  loggedDate: TODAY,
  hour,
  app: 'msedge.exe',
  site: name,
  activeSec,
});

async function setup(sites = [site('GitHub', 9, 3600), site('Jira', 10, 1800)]) {
  const { store } = await openTestStore();
  await store.write(async (tx) => {
    await store.repos.screenTime.addTime(tx, [part(9, 3600), part(10, 3600), part(11, 3000)]);
    await SITE_TIME_SETTING.save(tx, sites, store.clock.now());
  });
  const context: WriteContext = { store, today: () => TODAY, textSource: 'desktop_text' };
  const project = await store.write((tx) => store.repos.projects.create(tx, { name: 'Shop' }));
  const texts = async () => (await ruleSuggestions(store, TODAY, PC)).map(ruleSuggestionText);
  const link = (word: string, currentHour: number) =>
    runWrite(context, 'screen.linkBrowserWord', {
      word,
      projectId: project.id,
      today: TODAY,
      currentHour,
    });
  return { store, context, texts, link };
}

const NO_SITE =
  'You spent 2 h 50 min in Microsoft Edge with no project in the last 7 days. Which word in the tab titles means a project?';

describe('browser suggestions', () => {
  it('offers the work site with the most time', async () => {
    const { texts } = await setup();
    expect(await texts()).toEqual([
      'You spent 2 h 50 min in Microsoft Edge with no project in the last 7 days, 1 h of it on GitHub. Link GitHub to a project?',
    ]);
  });

  it('asks for a word when no site has 30 minutes, or its hours are gone', async () => {
    expect(await (await setup([site('GitHub', 9, 1799)])).texts()).toEqual([NO_SITE]);
    expect(await (await setup([site('GitHub', 15, 3600)])).texts()).toEqual([NO_SITE]);
  });

  it('says nothing on the phone, with the switch off, or after Not this app', async () => {
    const { store, context, texts } = await setup();
    expect(await ruleSuggestions(store, TODAY)).toEqual([]);
    await runWrite(context, 'screen.hideSuggestion', { app: 'msedge.exe' });
    expect(await texts()).toEqual([]);

    const other = await setup();
    await saveScreenTimeSettings(other.store, { suggestSites: false });
    expect(await other.texts()).toEqual([]);
  });

  it('links a word from now on, and asks again only after 2 more hours', async () => {
    const { store, texts, link } = await setup();
    await link('GitHub', 11);
    const rules = await store.repos.contextRules.listEnabled(store.db);
    expect(rules.map((rule) => [rule.appPattern, rule.titlePattern])).toEqual([['*', 'GitHub']]);
    expect(await texts()).toEqual([]);

    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [part(12, 3600), part(13, 3600), part(14, 60)]);
      const later = [site('GitHub', 12, 3600), site('Jira', 13, 2400)];
      await SITE_TIME_SETTING.save(tx, later, store.clock.now());
    });
    // GitHub is a project's word now, so the next site is offered.
    expect(await texts()).toEqual([
      'You spent 2 h 1 min in Microsoft Edge with no project in the last 7 days, 40 min of it on Jira. Link Jira to a project?',
    ]);
  });

  it('keeps asking when the word is refused', async () => {
    const { texts, link } = await setup();
    await expect(link('ab', 11)).rejects.toThrow();
    expect(await texts()).toHaveLength(1);
  });
});
