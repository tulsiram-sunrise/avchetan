import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { saveContextSettings } from '../context/settings';
import { type CollectorPort, createScreenRecorder } from './recorder';
import type { ScreenSession } from './sessions';
import {
  collectorConfig,
  DEFAULT_SCREEN_TIME_SETTINGS,
  recordingWindows,
  saveScreenTimeSettings,
} from './settings';

const MIN = 60_000;
const T0 = Date.parse('2026-12-18T09:00:00.000Z');

function session(seq: number, app: string, from: number, to: number): ScreenSession {
  return {
    seq,
    startedAtMs: T0 + from * MIN,
    endedAtMs: T0 + to * MIN,
    app,
    appName: app,
    title: 'secret plans.docx',
    watching: false,
    continues: false,
  };
}

/** A collector that hands out what it is given until it is acknowledged. */
function fakeCollector(held: ScreenSession[] = []) {
  const calls = { configured: [] as unknown[], acks: [] as number[], forgot: [] as number[] };
  let failAck = false;
  const port: CollectorPort = {
    configure: async (config) => {
      calls.configured.push(config);
    },
    take: async () => ({
      sessions: [...held],
      upTo: held.at(-1)?.seq ?? 0,
      dropped: 0,
    }),
    ack: async (upTo) => {
      if (failAck) throw new Error('ipc');
      calls.acks.push(upTo);
      held = held.filter((s) => s.seq > upTo);
    },
    forget: async (since) => {
      calls.forgot.push(since);
      held = held.filter((s) => s.startedAtMs < since);
    },
    icons: async () => ({}),
  };
  return {
    port,
    calls,
    add: (s: ScreenSession) => held.push(s),
    failAcks: (fail: boolean) => {
      failAck = fail;
    },
  };
}

describe('screen recorder', () => {
  it('writes hours and focus blocks, then acknowledges, without keeping a title', async () => {
    const { store } = await openTestStore();
    const collector = fakeCollector([
      session(1, 'Code.exe', 0, 40),
      session(2, 'Slack.exe', 40, 41),
    ]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });

    expect(await recorder.save(true)).toMatchObject({
      sessions: 2,
      held: 0,
      buckets: 2,
      focusBlocks: 1,
    });
    expect(collector.calls.acks).toEqual([2]);

    const buckets = await store.repos.screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(buckets.map((b) => [b.app, b.activeSec])).toEqual([
      ['Code.exe', 2400],
      ['Slack.exe', 60],
    ]);
    const blocks = await store.repos.screenTime.listFocusBlocks(
      store.db,
      '2026-12-18',
      '2026-12-18',
    );
    expect(blocks).toEqual([expect.objectContaining({ app: 'Code.exe', activeSec: 2400 })]);
    expect(JSON.stringify([buckets, blocks])).not.toContain('secret plans');
  });

  it('never counts a session twice when an acknowledgement is lost', async () => {
    const { store } = await openTestStore();
    const collector = fakeCollector([session(1, 'Code.exe', 0, 10)]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });

    collector.failAcks(true);
    await expect(recorder.save()).rejects.toThrow('ipc');
    collector.failAcks(false);
    collector.add(session(2, 'Code.exe', 10, 15));
    await recorder.save();

    const [bucket] = await store.repos.screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(bucket?.activeSec).toBe(15 * 60);
  });

  it('keeps sessions held when the write fails, to be written next time', async () => {
    const { store } = await openTestStore();
    const collector = fakeCollector([session(1, 'Code.exe', 0, 10)]);
    const broken = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'No/Such_Zone',
    });
    await expect(broken.save()).rejects.toThrow();
    expect(collector.calls.acks).toEqual([]);

    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });
    await recorder.save();
    expect(collector.calls.acks).toEqual([1]);
  });

  it('leaves out denied and ignored apps', async () => {
    const { store } = await openTestStore();
    await saveContextSettings(store, { denyList: ['KeePass.exe'] });
    await store.write((tx) => store.repos.screenTime.ignoreApp(tx, 'Spotify.exe', 'Spotify'));
    const collector = fakeCollector([
      session(1, 'KeePass.exe', 0, 5),
      session(2, 'spotify.exe', 5, 10),
      session(3, 'Code.exe', 10, 12),
    ]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });
    await recorder.save();

    const buckets = await store.repos.screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(buckets.map((b) => b.app)).toEqual(['Code.exe']);
  });

  it('forgets the last hour on this PC, held and written', async () => {
    const { store } = await openTestStore();
    const collector = fakeCollector([
      session(1, 'Code.exe', 0, 30),
      session(2, 'Code.exe', 30, 90),
    ]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });
    await recorder.save();

    await recorder.forgetLastHour(new Date(T0 + 150 * MIN).toISOString());

    expect(collector.calls.forgot).toEqual([T0 + 90 * MIN]);
    // 10:00 and 11:00 overlap the last hour (10:30–11:30); 09:00 stays.
    const buckets = await store.repos.screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(buckets.map((b) => b.hour)).toEqual([9]);
    // The block ended at 10:30, at the start of the last hour: forgotten.
    expect(
      await store.repos.screenTime.listFocusBlocks(store.db, '2026-12-18', '2026-12-18'),
    ).toEqual([]);
  });

  it('sends the collector its settings and the shared pause', async () => {
    const { store } = await openTestStore();
    await saveScreenTimeSettings(store, { enabled: true, idleCutoffMin: 5 });
    await saveContextSettings(store, { pausedUntil: '2026-12-18T10:00:00.000Z' });
    const collector = fakeCollector();
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });

    await recorder.configure('2026-12-18T09:30:00.000Z');

    expect(collector.calls.configured).toEqual([
      expect.objectContaining({
        enabled: true,
        recordingWindows: null,
        pausedUntilMs: Date.parse('2026-12-18T10:00:00.000Z'),
        idleCutoffSec: 300,
      }),
    ]);
  });
});

describe('screen time settings', () => {
  it('turns the hours into UTC ranges in the app\u2019s time zone, past midnight too', () => {
    const now = '2026-12-18T06:00:00.000Z'; // a Friday, 11:30 in India
    const windows = recordingWindows(
      { mode: 'hours', days: ['friday', 'saturday'], start: '22:00', end: '02:00' },
      now,
      'Asia/Kolkata',
    );
    expect(
      windows?.map((w) => [new Date(w.startMs).toISOString(), new Date(w.endMs).toISOString()]),
    ).toEqual([
      ['2026-12-18T16:30:00.000Z', '2026-12-18T20:30:00.000Z'],
      ['2026-12-19T16:30:00.000Z', '2026-12-19T20:30:00.000Z'],
      ['2026-12-25T16:30:00.000Z', '2026-12-25T20:30:00.000Z'],
    ]);
    expect(recordingWindows(DEFAULT_SCREEN_TIME_SETTINGS.schedule, now, 'UTC')).toBeNull();
  });

  it('keeps the evening the same local time across a daylight-saving change', () => {
    const windows = recordingWindows(
      { mode: 'hours', days: ['saturday', 'sunday'], start: '09:00', end: '17:00' },
      '2026-10-23T12:00:00.000Z',
      'Europe/London',
    );
    // Saturday 24 Oct is in summer time; the clocks go back early on Sunday 25 Oct.
    expect(windows?.slice(0, 2).map((w) => new Date(w.startMs).toISOString())).toEqual([
      '2026-10-24T08:00:00.000Z',
      '2026-10-25T09:00:00.000Z',
    ]);
  });

  it('drops a pause that is over and tidies the watch list', () => {
    const config = collectorConfig(
      { ...DEFAULT_SCREEN_TIME_SETTINGS, watchApps: [' Zoom.exe ', 'Zoom.exe', ''] },
      '2026-12-18T08:00:00.000Z',
      '2026-12-18T09:00:00.000Z',
      'UTC',
    );
    expect(config).toMatchObject({ enabled: false, pausedUntilMs: null, watchApps: ['Zoom.exe'] });
  });
});

describe('screen recorder: apps that follow your project', () => {
  const PROJECT = '01900000-0000-7000-8000-00000000000a';

  it('holds a short visit still going, then gives it the project before it', async () => {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.contextRules.create(tx, {
        appPattern: 'Code.exe',
        titlePattern: null,
        projectId: PROJECT,
        tagPaths: [],
        enabled: true,
      }),
    );
    const collector = fakeCollector([
      session(1, 'Code.exe', 0, 30),
      session(2, 'chrome.exe', 30, 34),
    ]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });

    // The timer's save: the browser visit may still be going, so it waits in the collector.
    expect(await recorder.save()).toMatchObject({ sessions: 1, held: 1 });
    expect(collector.calls.acks).toEqual([1]);

    // Back in the editor: the visit ended after 4 minutes and follows the project.
    collector.add(session(3, 'Code.exe', 34, 40));
    expect(await recorder.save()).toMatchObject({ sessions: 2, held: 0 });
    expect(collector.calls.acks).toEqual([1, 3]);

    const buckets = await store.repos.screenTime.listBuckets(store.db, '2026-12-18', '2026-12-18');
    expect(buckets.map((b) => [b.app, b.projectId, b.activeSec])).toEqual([
      ['Code.exe', PROJECT, 2160],
      ['chrome.exe', PROJECT, 240],
    ]);
  });

  it('judges the visit at a final save (lock, sleep, quit)', async () => {
    const { store } = await openTestStore();
    const collector = fakeCollector([session(1, 'chrome.exe', 0, 4)]);
    const recorder = createScreenRecorder({
      store,
      collector: collector.port,
      timeZone: () => 'UTC',
    });

    expect(await recorder.save(true)).toMatchObject({ sessions: 1, held: 0 });
    expect(collector.calls.acks).toEqual([1]);
  });
});
