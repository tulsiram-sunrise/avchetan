import type { FocusBlock, ScreenBucket } from '@avchetan/db/sqlite';
import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { dayScreenTimeQuery, unassignedScreenTimeQuery } from '../queries/screen-time';
import { runWrite, type WriteContext } from '../writes/actions';
import { clockText, screenDurationText, summarizeScreenDay } from './day';

const DAY = '2026-12-18';

const bucket = (over: Partial<ScreenBucket>): ScreenBucket =>
  ({
    id: `${over.loggedDate ?? DAY}-${over.hour ?? 9}-${over.app ?? 'Code.exe'}`,
    deviceId: 'pc',
    loggedDate: DAY,
    hour: 9,
    app: 'Code.exe',
    appName: 'Visual Studio Code',
    projectId: null,
    tagPaths: [],
    activeSec: 600,
    switchCount: 1,
    maxStreakSec: 300,
    ...over,
  }) as ScreenBucket;

describe('summarizeScreenDay', () => {
  it('puts projects first by time, then No project, each with its apps', () => {
    const summary = summarizeScreenDay(
      DAY,
      [
        bucket({ projectId: 'design', app: 'Figma.exe', appName: 'Figma', activeSec: 300 }),
        bucket({ projectId: 'eng', activeSec: 1200 }),
        bucket({ projectId: 'eng', hour: 10, app: 'CODE.EXE', activeSec: 600 }),
        bucket({ projectId: 'eng', app: 'msedge.exe', appName: 'Edge', activeSec: 900 }),
        bucket({ app: 'Figma.exe', appName: 'Figma', activeSec: 5000 }),
      ],
      [],
      new Set(),
    );

    expect(summary.totalSec).toBe(8000);
    expect(summary.projects.map((p) => [p.projectId, p.activeSec])).toEqual([
      ['eng', 2700],
      ['design', 300],
      [null, 5000],
    ]);
    // The same app in two cases is one app.
    expect(summary.projects[0]?.apps.map((a) => [a.app, a.activeSec])).toEqual([
      ['Code.exe', 1800],
      ['msedge.exe', 900],
    ]);
  });

  it('keeps the PCs’ and the phone’s time apart, by hour and in the app list', () => {
    const summary = summarizeScreenDay(
      DAY,
      [
        bucket({ activeSec: 1200 }),
        bucket({ hour: 9, app: 'com.slack', appName: 'Slack', activeSec: 3000 }),
        bucket({ hour: 14, app: 'com.maps', appName: 'Maps', activeSec: 600 }),
        bucket({ loggedDate: '2026-12-19', hour: 1, app: 'com.maps', activeSec: 900 }),
      ],
      [],
      new Set(),
    );
    expect(summary.devices).toEqual({ pcSec: 1200, phoneSec: 3600 });
    expect(summary.totalSec).toBe(4800);
    expect(summary.hours).toHaveLength(24);
    expect(summary.hours[9]).toEqual({ hour: 9, pcSec: 1200, phoneSec: 3000 });
    expect(summary.hours[1]).toEqual({ hour: 1, pcSec: 0, phoneSec: 0 });
    // The PCs' apps first, though the phone's Slack has more time.
    expect(summary.projects[0]?.apps.map((app) => [app.appName, app.onPhone])).toEqual([
      ['Visual Studio Code', false],
      ['Slack', true],
      ['Maps', true],
    ]);
  });

  it('counts the night from 23:00 to 04:00 the next morning as late, only this day in totals', () => {
    const summary = summarizeScreenDay(
      DAY,
      [
        bucket({ hour: 22, activeSec: 100 }),
        bucket({ hour: 23, activeSec: 200 }),
        bucket({ loggedDate: '2026-12-19', hour: 0, activeSec: 300 }),
        bucket({ loggedDate: '2026-12-19', hour: 4, activeSec: 400 }),
      ],
      [],
      new Set(),
    );

    expect(summary.lateSec).toBe(500);
    expect(summary.totalSec).toBe(300);
  });

  it('shows a block as logged only while its activity is there', () => {
    const block = (id: string, activityId: string | null) =>
      ({
        id,
        loggedDate: DAY,
        startedAt: `${DAY}T09:00:00.000Z`,
        endedAt: `${DAY}T09:40:00.000Z`,
        activeSec: 2400,
        projectId: null,
        app: 'Code.exe',
        activityId,
      }) as FocusBlock;
    const summary = summarizeScreenDay(
      DAY,
      [],
      [block('a', 'live'), block('b', 'deleted'), block('c', null)],
      new Set(['live']),
    );
    expect(summary.focusBlocks.map((b) => [b.id, b.logged])).toEqual([
      ['a', true],
      ['b', false],
      ['c', false],
    ]);
  });

  it('writes durations and 24-hour times', () => {
    expect(screenDurationText(30)).toBe('under 1 min');
    expect(screenDurationText(7800)).toBe('2 h 10 min');
    expect(clockText('2026-12-18T04:35:00.000Z', 'Asia/Kolkata')).toBe('10:05');
    expect(clockText('2026-12-18T23:05:00.000Z', 'UTC')).toBe('23:05');
  });
});

async function setup() {
  const { store } = await openTestStore();
  const context: WriteContext = { store, today: () => DAY, textSource: 'desktop_text' };
  const project = await store.write((tx) =>
    store.repos.projects.create(tx, { name: 'Engineering' }),
  );
  return { store, context, project };
}

const part = (over: { app?: string; projectId?: string | null; hour?: number } = {}) => ({
  loggedDate: DAY,
  hour: over.hour ?? 9,
  app: over.app ?? 'Figma.exe',
  appName: 'Figma',
  projectId: over.projectId ?? null,
  tagPaths: [],
  activeSec: 1200,
  switchCount: 1,
  maxStreakSec: 600,
});

describe('the Screen time card’s writes', () => {
  it('logs a focus block once, as a Work activity with its times and minutes', async () => {
    const { store, context, project } = await setup();
    const block = await store.write((tx) =>
      store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: DAY,
        startedAt: '2026-12-18T04:35:00.000Z',
        endedAt: '2026-12-18T06:10:00.000Z',
        activeSec: 5700,
        projectId: project.id,
        app: null,
      }),
    );

    const args = { id: block.id, timeZone: 'Asia/Kolkata' };
    const activity = await runWrite(context, 'screen.logFocusBlock', args);
    const work = await store.repos.categories.findBySlug(store.db, 'work');

    expect(activity).toMatchObject({
      title: 'Focused on Engineering, 10:05–11:40',
      categoryId: work?.id,
      projectId: project.id,
      loggedDate: DAY,
      metrics: { duration_min: 95 },
      origin: 'user',
    });
    // Again: the same activity, not a second one.
    expect((await runWrite(context, 'screen.logFocusBlock', args)).id).toBe(activity.id);
    const card = await dayScreenTimeQuery(store, DAY).queryFn();
    expect(card.focusBlocks[0]?.logged).toBe(true);

    // Deleting the activity lets it be logged again.
    await runWrite(context, 'activity.delete', { id: activity.id });
    expect((await dayScreenTimeQuery(store, DAY).queryFn()).focusBlocks[0]?.logged).toBe(false);
    const again = await runWrite(context, 'screen.logFocusBlock', args);
    expect(again.id).not.toBe(activity.id);
  });

  it('uses the project’s usual category when it has one', async () => {
    const { store, context, project } = await setup();
    const health = await store.repos.categories.findBySlug(store.db, 'health');
    if (!health) throw new Error('no health category');
    const block = await store.write(async (tx) => {
      await store.repos.activities.create(tx, {
        title: 'Planned the beds',
        categoryId: health.id,
        loggedDate: DAY,
        projectId: project.id,
      });
      return store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: DAY,
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:30:00.000Z',
        activeSec: 1800,
        projectId: project.id,
        app: null,
      });
    });
    const activity = await runWrite(context, 'screen.logFocusBlock', {
      id: block.id,
      timeZone: 'UTC',
    });
    expect(activity.categoryId).toBe(health.id);
  });

  it('ignores an app: on the list, and its time is gone', async () => {
    const { store, context } = await setup();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [part(), part({ app: 'Code.exe' })]),
    );

    await runWrite(context, 'screen.ignoreApp', { app: 'Figma.exe', appName: 'Figma' });

    expect(await store.repos.screenTime.isIgnored(store.db, 'figma.exe')).toBe(true);
    const card = await dayScreenTimeQuery(store, DAY).queryFn();
    expect(card.projects.flatMap((p) => p.apps.map((a) => a.app))).toEqual(['Code.exe']);
  });

  it('assigns an app to a project with a rule, and moves its finished hours when asked', async () => {
    const { store, context, project } = await setup();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [part(), part({ hour: 10 }), part({ hour: 11 })]),
    );

    await runWrite(context, 'screen.assignApp', { app: 'Figma.exe', projectId: project.id });
    const rules = await store.repos.contextRules.listEnabled(store.db);
    expect(rules).toMatchObject([
      { appPattern: 'Figma.exe', titlePattern: null, projectId: project.id },
    ]);

    // 11:00 is the current hour: it is offered and moved without it.
    const offer = unassignedScreenTimeQuery(store, 'Figma.exe', DAY, 11);
    expect(await offer.queryFn()).toBe(2400);
    const moved = await runWrite(context, 'screen.moveRecent', {
      app: 'Figma.exe',
      projectId: project.id,
      today: DAY,
      currentHour: 11,
    });
    expect(moved).toEqual({ buckets: 2, activeSec: 2400 });
    const card = await dayScreenTimeQuery(store, DAY).queryFn();
    expect(card.projects.map((p) => [p.projectId, p.activeSec])).toEqual([
      [project.id, 2400],
      [null, 1200],
    ]);
  });

  it('takes an app off the ignore list', async () => {
    const { store, context } = await setup();
    await runWrite(context, 'screen.ignoreApp', { app: 'Figma.exe', appName: 'Figma' });
    await runWrite(context, 'screen.unignoreApp', { app: 'FIGMA.EXE' });
    expect(await store.repos.screenTime.isIgnored(store.db, 'Figma.exe')).toBe(false);
  });

  it('deletes a range of days, or everything, and refuses a range back to front', async () => {
    const { store, context } = await setup();
    const on = (loggedDate: string) => ({ ...part(), loggedDate });
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [on('2026-12-10'), on('2026-12-12'), on('2026-12-15')]),
    );
    await store.write((tx) => store.repos.appIcons.save(tx, 'Code.exe', testIconPng('a')));
    const icons = async () => (await store.repos.appIcons.list(store.db)).length;
    const left = async () =>
      (await store.repos.screenTime.listBuckets(store.db, '2026-01-01', '2026-12-31')).map(
        (bucket) => bucket.loggedDate,
      );

    await expect(
      runWrite(context, 'screen.deleteRange', { from: '2026-12-15', to: '2026-12-10' }),
    ).rejects.toThrow();
    await runWrite(context, 'screen.deleteRange', { from: '2026-12-11', to: '2026-12-15' });
    expect(await left()).toEqual(['2026-12-10']);
    expect(await icons()).toBe(1);
    await runWrite(context, 'screen.deleteRange', { everything: true });
    expect(await left()).toEqual([]);
    expect(await icons()).toBe(0);
  });

  it('deletes one day’s screen time', async () => {
    const { store, context } = await setup();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [part(), { ...part(), loggedDate: '2026-12-17' }]),
    );
    await runWrite(context, 'screen.deleteDay', { day: DAY });
    expect((await dayScreenTimeQuery(store, DAY).queryFn()).totalSec).toBe(0);
    expect((await dayScreenTimeQuery(store, '2026-12-17').queryFn()).totalSec).toBe(1200);
  });
});
