import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { syncOutbox } from '../../schema/sqlite/tables';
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
