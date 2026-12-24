import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { insertRows, openTestStore } from '../../../testing';
import { screenBuckets, syncOutbox } from '../../schema/sqlite/tables';
import { type ScreenTimeAdd, screenBucketId } from './screen-time';

const PROJECT = '01900000-0000-7000-8000-000000000001';

const part = (over: Partial<ScreenTimeAdd> = {}): ScreenTimeAdd => ({
  loggedDate: '2026-12-18',
  hour: 9,
  app: 'Code.exe',
  appName: 'Visual Studio Code',
  projectId: PROJECT,
  tagPaths: ['code'],
  activeSec: 300,
  switchCount: 2,
  maxStreakSec: 200,
  ...over,
});

async function outboxHas(
  store: Awaited<ReturnType<typeof openTestStore>>['store'],
  table: string,
  id: string,
) {
  const rows = await store.db
    .select()
    .from(syncOutbox)
    .where(and(eq(syncOutbox.tableName, table), eq(syncOutbox.recordId, id)));
  return rows.length === 1;
}

describe('screenTime.addTime', () => {
  it('adds to the hour instead of replacing it, keeping the longer streak', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    await store.write((tx) => screenTime.addTime(tx, [part()]));
    // A restart: the next write brings less than the stored total.
    const [bucket] = await store.write((tx) =>
      screenTime.addTime(tx, [
        part({ activeSec: 60, switchCount: 1, maxStreakSec: 60, tagPaths: ['work'] }),
      ]),
    );

    expect(bucket).toMatchObject({
      activeSec: 360,
      switchCount: 3,
      maxStreakSec: 200,
      tagPaths: ['code', 'work'],
      hour: 9,
      deviceId: bucket?.updatedByDevice,
    });
    expect(await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18')).toHaveLength(1);
    expect(await outboxHas(store, 'screen_buckets', bucket?.id ?? '')).toBe(true);
  });

  it('keeps apps, hours and projects apart, and treats the app name without case', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    await store.write((tx) =>
      screenTime.addTime(tx, [
        part(),
        part({ app: 'code.exe' }),
        part({ hour: 10 }),
        part({ projectId: null }),
        part({ app: 'WINWORD.EXE', appName: 'Word' }),
      ]),
    );

    const buckets = await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(buckets).toHaveLength(4);
    const code9 = buckets.find(
      (b) => b.hour === 9 && b.projectId === PROJECT && b.app === 'Code.exe',
    );
    expect(code9?.activeSec).toBe(600);
  });

  it('starts a deleted bucket again, so deleted time never comes back', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    await store.write((tx) => screenTime.addTime(tx, [part({ activeSec: 1200 })]));
    await store.write((tx) => screenTime.deleteDays(tx, '2026-12-18', '2026-12-18'));
    expect(await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18')).toEqual([]);

    const [bucket] = await store.write((tx) => screenTime.addTime(tx, [part({ activeSec: 30 })]));
    expect(bucket).toMatchObject({ activeSec: 30, deletedAt: null });
  });

  it('derives the same ID on every device for the same hour, app and project', () => {
    const a = screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', null);
    expect(screenBucketId('pc-1', '2026-12-18', 9, ' code.exe ', null)).toBe(a);
    expect(screenBucketId('pc-2', '2026-12-18', 9, 'Code.exe', null)).not.toBe(a);
    expect(screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', PROJECT)).not.toBe(a);
  });

  it.each([
    ['an hour past 23', { hour: 24 }],
    ['negative seconds', { activeSec: -1 }],
    ['a fraction of a second', { activeSec: 1.5 }],
    ['no app', { app: '  ' }],
    ['a bad date', { loggedDate: '2026-02-30' }],
  ])('refuses %s', async (_, over) => {
    const { store } = await openTestStore();
    await expect(
      store.write((tx) => store.repos.screenTime.addTime(tx, [part(over)])),
    ).rejects.toMatchObject({ code: 'invalid_screen_time' });
  });
});

describe('screenTime.saveFocusBlock', () => {
  const block = {
    loggedDate: '2026-12-18',
    startedAt: '2026-12-18T09:00:00.000Z',
    endedAt: '2026-12-18T09:30:00.000Z',
    activeSec: 1700,
    projectId: PROJECT,
    app: null,
  };

  it('grows the same block at later writes and never shrinks it', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    const first = await store.write((tx) => screenTime.saveFocusBlock(tx, block));
    const longer = await store.write((tx) =>
      screenTime.saveFocusBlock(tx, {
        ...block,
        endedAt: '2026-12-18T10:10:00.000Z',
        activeSec: 4000,
      }),
    );
    const shorter = await store.write((tx) => screenTime.saveFocusBlock(tx, block));

    expect(longer.id).toBe(first.id);
    expect(shorter).toMatchObject({ endedAt: '2026-12-18T10:10:00.000Z', activeSec: 4000 });
    expect(first.activityId).toBeNull();
    expect(await screenTime.listFocusBlocks(store.db, '2026-12-18', '2026-12-18')).toHaveLength(1);
    expect(await outboxHas(store, 'focus_blocks', first.id)).toBe(true);
  });

  it('leaves a deleted block deleted when it is saved again', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    await store.write((tx) => screenTime.saveFocusBlock(tx, block));
    const deleted = await store.write((tx) =>
      screenTime.deleteDays(tx, '2026-12-18', '2026-12-18'),
    );
    expect(deleted).toEqual({ buckets: 0, focusBlocks: 1 });

    const again = await store.write((tx) =>
      screenTime.saveFocusBlock(tx, { ...block, endedAt: '2026-12-18T11:00:00.000Z' }),
    );
    expect(again.deletedAt).not.toBeNull();
    expect(await screenTime.listFocusBlocks(store.db, '2026-12-18', '2026-12-18')).toEqual([]);
  });

  it('refuses a block that ends before it starts', async () => {
    const { store } = await openTestStore();
    await expect(
      store.write((tx) =>
        store.repos.screenTime.saveFocusBlock(tx, {
          ...block,
          endedAt: '2026-12-18T08:00:00.000Z',
        }),
      ),
    ).rejects.toMatchObject({ code: 'invalid_screen_time' });
  });
});

describe('screenTime.deleteDays', () => {
  it('deletes only the days asked for', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    await store.write((tx) =>
      screenTime.addTime(tx, [
        part({ loggedDate: '2026-12-16' }),
        part({ loggedDate: '2026-12-17' }),
        part({ loggedDate: '2026-12-18' }),
      ]),
    );
    const deleted = await store.write((tx) =>
      screenTime.deleteDays(tx, '2026-12-16', '2026-12-17'),
    );

    expect(deleted.buckets).toBe(2);
    const left = await screenTime.listBuckets(store.db, '2026-12-01', '2026-12-31');
    expect(left.map((b) => b.loggedDate)).toEqual(['2026-12-18']);
  });
  it('leaves a tombstone that no longer says which app or how long', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    const [bucket] = await store.write((tx) => screenTime.addTime(tx, [part()]));
    const block = await store.write((tx) =>
      screenTime.saveFocusBlock(tx, {
        loggedDate: '2026-12-18',
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:30:00.000Z',
        activeSec: 1700,
        projectId: null,
        app: 'Code.exe',
      }),
    );

    await store.write((tx) => screenTime.deleteDays(tx, '2026-12-18', '2026-12-18'));

    const gone = await store.db
      .select()
      .from(screenBuckets)
      .where(eq(screenBuckets.id, bucket?.id ?? ''));
    expect(gone[0]).toMatchObject({
      app: '',
      appName: '',
      tagPaths: [],
      activeSec: 0,
      switchCount: 0,
      maxStreakSec: 0,
    });
    expect(gone[0]?.deletedAt).not.toBeNull();
    expect(await outboxHas(store, 'screen_buckets', bucket?.id ?? '')).toBe(true);
    expect(await screenTime.focusBlockById(store.db, block.id)).toMatchObject({
      app: null,
      activeSec: 0,
    });

    // Time again in that hour is written in full.
    const [again] = await store.write((tx) => screenTime.addTime(tx, [part({ activeSec: 60 })]));
    expect(again).toMatchObject({
      app: 'Code.exe',
      appName: 'Visual Studio Code',
      activeSec: 60,
      deletedAt: null,
    });
  });

  it('deletes more hours than one statement may bind', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    // 2,100 buckets: 30 apps × 70 hours, past MAX_BOUND (900) twice, put in with a few statements
    // (one at a time through addTime took over 10 s on a busy CI runner).
    const now = store.clock.now();
    const rows = Array.from({ length: 2100 }, (_, index) => {
      const fields = part({
        loggedDate: `2026-11-${String(10 + Math.floor(index / 720)).padStart(2, '0')}`,
        hour: Math.floor(index / 30) % 24,
        app: `App${index % 30}.exe`,
      });
      return {
        ...fields,
        id: screenBucketId(store.deviceId, fields.loggedDate, fields.hour, fields.app, PROJECT),
        deviceId: store.deviceId,
        projectId: PROJECT,
        tagPaths: fields.tagPaths ?? [],
        createdAt: now,
        updatedAt: now,
        updatedByDevice: store.deviceId,
      };
    });
    await insertRows(store, screenBuckets, rows);

    const deleted = await store.write((tx) =>
      screenTime.deleteDays(tx, '1970-01-01', '9999-12-31'),
    );

    expect(deleted.buckets).toBe(2100);
    expect(await screenTime.listBuckets(store.db, '2026-11-01', '2026-11-30')).toEqual([]);
  });
});

describe('screenTime ignore list', () => {
  it('adds, finds without case, takes off and adds back the same row', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;

    const added = await store.write((tx) => screenTime.ignoreApp(tx, ' Spotify.exe ', 'Spotify'));
    expect(added).toMatchObject({ app: 'Spotify.exe', appName: 'Spotify' });
    expect(await screenTime.isIgnored(store.db, 'spotify.exe')).toBe(true);

    expect(await store.write((tx) => screenTime.unignoreApp(tx, 'SPOTIFY.EXE'))).toBe(true);
    expect(await screenTime.isIgnored(store.db, 'Spotify.exe')).toBe(false);
    expect(await store.write((tx) => screenTime.unignoreApp(tx, 'Spotify.exe'))).toBe(false);

    const back = await store.write((tx) => screenTime.ignoreApp(tx, 'Spotify.exe', 'Spotify'));
    expect(back.id).toBe(added.id);
    expect(await screenTime.listIgnoredApps(store.db)).toHaveLength(1);
    expect(await outboxHas(store, 'screen_ignored_apps', added.id)).toBe(true);
  });
});

describe('screenTime.deleteApp', () => {
  it('deletes the app on every device, without case, and its blocks without a project', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    await store.write(async (tx) => {
      await screenTime.addTime(tx, [
        part({ app: 'Figma.exe', projectId: null }),
        part({ app: 'figma.EXE', hour: 10 }),
        part(),
      ]);
      await screenTime.saveFocusBlock(tx, {
        loggedDate: '2026-12-18',
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:40:00.000Z',
        activeSec: 2400,
        projectId: null,
        app: 'Figma.exe',
      });
    });

    const deleted = await store.write((tx) => screenTime.deleteApp(tx, 'FIGMA.exe'));

    expect(deleted).toEqual({ buckets: 2, focusBlocks: 1 });
    const left = await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(left.map((bucket) => bucket.app)).toEqual(['Code.exe']);
  });
});

describe('screenTime.moveToProject', () => {
  const range = {
    app: 'Figma.exe',
    from: '2026-12-12',
    to: '2026-12-18',
    before: { loggedDate: '2026-12-18', hour: 10 },
  };

  it('moves only finished, unassigned hours, adding into the project bucket', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    await store.write((tx) =>
      screenTime.addTime(tx, [
        part({ app: 'Figma.exe', projectId: null, loggedDate: '2026-12-12', activeSec: 600 }),
        part({ app: 'Figma.exe', projectId: null, activeSec: 300, maxStreakSec: 250 }),
        // Already in the project this hour: the moved time is added to it.
        part({ app: 'Figma.exe', activeSec: 100, maxStreakSec: 90 }),
        // The current hour, still being recorded, and a day outside the range.
        part({ app: 'Figma.exe', projectId: null, hour: 10 }),
        part({ app: 'Figma.exe', projectId: null, loggedDate: '2026-12-11' }),
      ]),
    );
    expect(
      (await screenTime.unassigned(store.db, range)).reduce((sum, b) => sum + b.activeSec, 0),
    ).toBe(900);

    const moved = await store.write((tx) => screenTime.moveToProject(tx, range, PROJECT));

    expect(moved).toEqual({ buckets: 2, activeSec: 900 });
    const buckets = await screenTime.listBuckets(store.db, '2026-12-11', '2026-12-18');
    const summary = buckets.map((b) => [b.loggedDate, b.hour, b.projectId, b.activeSec]);
    expect(summary).toEqual([
      ['2026-12-11', 9, null, 300],
      ['2026-12-12', 9, PROJECT, 600],
      ['2026-12-18', 9, PROJECT, 400],
      ['2026-12-18', 10, null, 300],
    ]);
    expect(buckets.find((b) => b.loggedDate === '2026-12-18' && b.hour === 9)).toMatchObject({
      maxStreakSec: 250,
      switchCount: 4,
    });
    expect(await screenTime.unassigned(store.db, range)).toEqual([]);
  });

  it('keeps the recording device on the moved bucket, so it can add to it later', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    const [source] = await store.write((tx) =>
      screenTime.addTime(tx, [part({ app: 'Figma.exe', projectId: null })]),
    );
    await store.write((tx) => screenTime.moveToProject(tx, range, PROJECT));
    const [moved] = await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(moved?.id).toBe(
      screenBucketId(source?.deviceId ?? '', '2026-12-18', 9, 'figma.exe', PROJECT),
    );
  });
});

describe('screenTime.setFocusBlockActivity', () => {
  it('remembers the activity a block was logged as', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    const block = await store.write((tx) =>
      screenTime.saveFocusBlock(tx, {
        loggedDate: '2026-12-18',
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:40:00.000Z',
        activeSec: 2400,
        projectId: PROJECT,
        app: null,
      }),
    );
    const activityId = '01900000-0000-7000-8000-0000000000aa';
    const saved = await store.write((tx) =>
      screenTime.setFocusBlockActivity(tx, block.id, activityId),
    );
    expect(saved.activityId).toBe(activityId);
    // A later write that grows the block keeps it.
    const grown = await store.write((tx) =>
      screenTime.saveFocusBlock(tx, {
        loggedDate: '2026-12-18',
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:50:00.000Z',
        activeSec: 3000,
        projectId: PROJECT,
        app: null,
      }),
    );
    expect(grown.activityId).toBe(activityId);
  });
});

describe('activities.usualCategoryOf', () => {
  it('gives the category most of the project’s live activities are in', async () => {
    const { store } = await openTestStore();
    const { activities, projects, categories } = store.repos;
    const [work, health] = await Promise.all([
      categories.findBySlug(store.db, 'work'),
      categories.findBySlug(store.db, 'health'),
    ]);
    if (!work || !health) throw new Error('no seed categories');
    const project = await store.write((tx) => projects.create(tx, { name: 'Garden' }));
    expect(await activities.usualCategoryOf(store.db, project.id)).toBeNull();

    await store.write(async (tx) => {
      const base = { loggedDate: '2026-12-18', projectId: project.id };
      await activities.create(tx, { ...base, title: 'Dug beds', categoryId: health.id });
      await activities.create(tx, { ...base, title: 'Planned', categoryId: work.id });
      const gone = await activities.create(tx, { ...base, title: 'X', categoryId: work.id });
      await activities.softDelete(tx, gone.id);
      await activities.create(tx, { ...base, title: 'Weeded', categoryId: health.id });
    });

    expect(await activities.usualCategoryOf(store.db, project.id)).toBe(health.id);
  });
});

describe('screenTime sums', () => {
  it('adds each day up, with the evening and the early morning apart', async () => {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        part({ hour: 2, activeSec: 100 }),
        part({ hour: 9, activeSec: 200 }),
        part({ hour: 23, activeSec: 300 }),
        part({ hour: 23, app: 'Figma.exe', activeSec: 50 }),
        part({ loggedDate: '2026-12-19', hour: 1, activeSec: 70 }),
      ]),
    );

    const days = await store.repos.screenTime.dailyTotals(store.db, {
      from: '2026-12-18',
      to: '2026-12-19',
      eveningFrom: 23,
      morningUntil: 4,
    });

    expect(days).toEqual([
      { loggedDate: '2026-12-18', activeSec: 650, eveningSec: 350, morningSec: 100 },
      { loggedDate: '2026-12-19', activeSec: 70, eveningSec: 0, morningSec: 70 },
    ]);
  });

  it('sums a project in all and since a day', async () => {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        part({ loggedDate: '2026-11-30', activeSec: 600 }),
        part({ activeSec: 300 }),
        part({ projectId: null, activeSec: 1000 }),
      ]),
    );
    expect(await store.repos.screenTime.projectSeconds(store.db, PROJECT, '2026-12-01')).toEqual({
      allSec: 900,
      sinceSec: 300,
    });
    expect(
      await store.repos.screenTime.projectSeconds(
        store.db,
        '01900000-0000-7000-8000-000000000009',
        '2026-12-01',
      ),
    ).toEqual({ allSec: 0, sinceSec: 0 });
  });
});
