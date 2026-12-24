import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { type ScreenTimeAdd, screenBucketId } from './screen-time';

/** The context name of an hour (ADR-0039): its own bucket, blanked on delete, kept on a move. */

const PROJECT = '01900000-0000-7000-8000-000000000001';

const part = (over: Partial<ScreenTimeAdd> = {}): ScreenTimeAdd => ({
  loggedDate: '2026-12-18',
  hour: 9,
  app: 'Code.exe',
  appName: 'Visual Studio Code',
  projectId: null,
  tagPaths: [],
  activeSec: 300,
  switchCount: 1,
  maxStreakSec: 300,
  ...over,
});

describe('screen time context names', () => {
  it('leaves the ID of an hour without a name as v0.8.0 made it', () => {
    const before = screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', null);
    expect(screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', null, null)).toBe(before);
    expect(screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', null, ' ')).toBe(before);
    const named = screenBucketId('pc-1', '2026-12-18', 9, 'Code.exe', null, 'avchetan');
    expect(named).not.toBe(before);
    expect(screenBucketId('pc-1', '2026-12-18', 9, 'code.exe', null, 'AVCHETAN')).toBe(named);
  });

  it('keeps each name of one app and hour in its own bucket, adding to it', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    await store.write((tx) =>
      screenTime.addTime(tx, [
        part({ contextName: 'avchetan' }),
        part({ contextName: 'client-site', activeSec: 120 }),
        part({ activeSec: 60 }),
      ]),
    );
    await store.write((tx) => screenTime.addTime(tx, [part({ contextName: 'avchetan' })]));

    const buckets = await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    const byName = Object.fromEntries(buckets.map((b) => [b.contextName ?? '-', b.activeSec]));
    expect(byName).toEqual({ avchetan: 600, 'client-site': 120, '-': 60 });
  });

  it('refuses a name past 60 characters', async () => {
    const { store } = await openTestStore();
    await expect(
      store.write((tx) =>
        store.repos.screenTime.addTime(tx, [part({ contextName: 'x'.repeat(61) })]),
      ),
    ).rejects.toMatchObject({ code: 'invalid_screen_time' });
  });

  it('blanks the name with the app and minutes when deleted', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    const [bucket] = await store.write((tx) =>
      screenTime.addTime(tx, [part({ contextName: 'avchetan' })]),
    );
    await store.write((tx) => screenTime.deleteApp(tx, 'Code.exe'));

    const row = await store.db.query.screenBuckets.findFirst({
      where: (table, { eq }) => eq(table.id, bucket?.id ?? ''),
    });
    expect(row).toMatchObject({ app: '', contextName: null, activeSec: 0 });
    expect(row?.deletedAt).not.toBeNull();
  });

  it('keeps the name when the hour moves to a project', async () => {
    const { store } = await openTestStore();
    const { screenTime } = store.repos;
    const [source] = await store.write((tx) =>
      screenTime.addTime(tx, [part({ contextName: 'avchetan' })]),
    );
    await store.write((tx) =>
      screenTime.moveToProject(
        tx,
        {
          app: 'Code.exe',
          from: '2026-12-18',
          to: '2026-12-18',
          before: { loggedDate: '2026-12-18', hour: 10 },
        },
        PROJECT,
      ),
    );

    const [moved] = await screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(moved).toMatchObject({ projectId: PROJECT, contextName: 'avchetan', activeSec: 300 });
    expect(moved?.id).toBe(
      screenBucketId(source?.deviceId ?? '', '2026-12-18', 9, 'Code.exe', PROJECT, 'avchetan'),
    );
  });
});
