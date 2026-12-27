import { type CollectorPort, type ScreenSession, saveScreenTimeSettings } from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import { ManualScheduler } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { loadAppLock, saveAppLock } from './app-lock';
import { startScreenTime } from './screen-time';

const MIN = 60_000;

const NOW = '2026-12-28T12:00:00.000Z';

/** `minutes` in an app, just ended, as the collector hands it over. */
const visit = (seq: number, app: string, minutes: number): ScreenSession => ({
  seq,
  startedAtMs: Date.parse(NOW) - minutes * MIN,
  endedAtMs: Date.parse(NOW),
  app: `${app}.exe`,
  appName: app,
  title: '',
  watching: false,
  continues: false,
});

function fakeCollector() {
  const calls = { configured: 0, takes: 0 };
  const held: ScreenSession[] = [];
  const collector: CollectorPort = {
    configure: async () => {
      calls.configured += 1;
    },
    take: async () => {
      calls.takes += 1;
      return { sessions: [...held], upTo: held.at(-1)?.seq ?? 0, dropped: 0 };
    },
    ack: async () => undefined,
    forget: async () => undefined,
    icons: async () => ({}),
  };
  return { collector, calls, held };
}

async function setUp(notifyFails = false) {
  const { store } = await openTestStore({ start: NOW });
  const scheduler = new ManualScheduler();
  const { collector, calls, held } = fakeCollector();
  const told: string[] = [];
  const service = startScreenTime({
    store,
    scheduler,
    collector,
    timeZone: () => 'UTC',
    announce: () => undefined,
    notifyGoal: async (title) => {
      if (notifyFails) throw new Error('no notifications');
      told.push(title);
    },
  });
  const limit = (app: string) =>
    store.write((tx) =>
      store.repos.screenGoals.save(tx, {
        subject: 'app',
        app: `${app}.exe`,
        appName: app,
        direction: 'at_most',
        minutes: 30,
        notify: true,
      }),
    );
  return { store, scheduler, calls, service, held, told, limit };
}

describe('screen time on the PC', () => {
  it('tells the collector it is off, and runs no timer, until it is turned on', async () => {
    const { scheduler, calls, service } = await setUp();
    await service.refresh();
    expect(calls.configured).toBe(1);
    expect(scheduler.pending).toBe(0);
  });

  it('saves at the Save every interval, and follows a new one', async () => {
    const { store, scheduler, calls, service } = await setUp();
    await saveScreenTimeSettings(store, { enabled: true, saveEveryMin: 15 });
    await service.refresh();
    const afterRefresh = calls.takes;

    scheduler.advance(15 * MIN);
    await Promise.resolve();
    expect(calls.takes).toBe(afterRefresh + 1);

    await saveScreenTimeSettings(store, { saveEveryMin: 5 });
    await service.refresh();
    const before = calls.takes;
    scheduler.advance(5 * MIN);
    await Promise.resolve();
    expect(calls.takes).toBe(before + 1);
    // Only the new interval and the midnight save are waiting.
    expect(scheduler.pending).toBe(2);
  });

  it('saves what was held and stops its timers when turned off', async () => {
    const { store, scheduler, calls, service } = await setUp();
    await saveScreenTimeSettings(store, { enabled: true });
    await service.refresh();
    await saveScreenTimeSettings(store, { enabled: false });
    const before = calls.takes;
    await service.refresh();
    expect(calls.takes).toBe(before + 1);
    expect(scheduler.pending).toBe(0);
  });

  it('tells once when a save passes a goal', async () => {
    const { service, held, told, limit } = await setUp();
    await limit('Game');
    held.push(visit(1, 'Game', 40));
    await service.save();
    held.push(visit(2, 'Game', 5));
    await service.save();
    expect(told).toEqual(['Game: 40 min today, over your 30 min']);
  });

  it('names nothing with the app lock on', async () => {
    const { store, service, held, told, limit } = await setUp();
    await saveAppLock(store, { ...(await loadAppLock(store)), enabled: true });
    await limit('Game');
    held.push(visit(1, 'Game', 40));
    await service.save();
    expect(told).toEqual(['A screen time goal was passed']);
  });

  it('keeps the time when the notification can’t be shown', async () => {
    const { store, service, held, limit } = await setUp(true);
    await limit('Game');
    held.push(visit(1, 'Game', 40));
    await service.save();
    const rows = await store.repos.screenTime.listBuckets(store.db, '2026-12-28', '2026-12-28');
    expect(rows.reduce((sum, row) => sum + row.activeSec, 0)).toBe(40 * 60);
  });
});
