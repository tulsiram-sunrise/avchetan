import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { type ScreenGoalFields, screenGoalId } from './screen-goals';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];
const save = (store: Store, goal: ScreenGoalFields) =>
  store.write((tx) => store.repos.screenGoals.save(tx, goal));
const list = (store: Store) => store.repos.screenGoals.list(store.db);

const PROJECT = '01900000-0000-7000-8000-000000000001';
const youtube = {
  subject: 'app',
  app: 'com.google.android.youtube',
  appName: 'YouTube',
  direction: 'at_most',
  minutes: 30,
} as const;

describe('screen time goals', () => {
  it('makes a goal on the card and the widget, without a notification', async () => {
    const { store } = await openTestStore();
    expect(await save(store, youtube)).toMatchObject({
      ...youtube,
      projectId: null,
      devices: 'all',
      onCard: true,
      onWidget: true,
      notify: false,
    });
  });

  it('changes the goal with the same subject and direction, keeping its switches', async () => {
    const { store } = await openTestStore();
    await save(store, { ...youtube, notify: true, onWidget: false });
    await save(store, { ...youtube, app: 'COM.Google.Android.YouTube', minutes: 45 });
    const goals = await list(store);
    expect(goals).toHaveLength(1);
    expect(goals[0]).toMatchObject({ minutes: 45, notify: true, onWidget: false });
  });

  it('keeps apart other directions, projects and the devices of a total', async () => {
    const { store } = await openTestStore();
    const total = { subject: 'total', direction: 'at_most', minutes: 360 } as const;
    await save(store, youtube);
    await save(store, { ...youtube, direction: 'at_least' });
    await save(store, {
      subject: 'project',
      projectId: PROJECT,
      direction: 'at_least',
      minutes: 180,
    });
    for (const devices of ['all', 'pc', 'phone'] as const) await save(store, { ...total, devices });
    expect((await list(store)).map((goal) => [goal.subject, goal.devices])).toEqual([
      ['app', 'all'],
      ['app', 'all'],
      ['project', 'all'],
      ['total', 'all'],
      ['total', 'pc'],
      ['total', 'phone'],
    ]);
  });

  it('refuses a goal of no minutes, or of more than a day', async () => {
    const { store } = await openTestStore();
    for (const minutes of [0, 1441, 1.5]) {
      await expect(save(store, { ...youtube, minutes })).rejects.toMatchObject({
        code: 'invalid_screen_time',
      });
    }
    expect(await list(store)).toEqual([]);
  });

  it('starts a removed goal afresh when it is made again', async () => {
    const { store } = await openTestStore();
    const id = screenGoalId(youtube);
    await save(store, { ...youtube, notify: true, onCard: false });
    expect(await store.write((tx) => store.repos.screenGoals.remove(tx, id))).toBe(true);
    expect(await store.write((tx) => store.repos.screenGoals.remove(tx, id))).toBe(false);
    expect(await list(store)).toEqual([]);
    expect(await save(store, youtube)).toMatchObject({ id, notify: false, onCard: true });
  });

  it('is in the export', async () => {
    const { store } = await openTestStore();
    await save(store, youtube);
    const { tables } = await store.exportData();
    expect(tables.screen_goals).toMatchObject([{ app_name: 'YouTube', minutes: 30 }]);
  });
});
