import { type CollectorPort, saveScreenTimeSettings } from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import { ManualScheduler } from '@avchetan/shared/testing';
import { describe, expect, it } from 'vitest';
import { startScreenTime } from './screen-time';

const MIN = 60_000;

function fakeCollector() {
  const calls = { configured: 0, takes: 0 };
  const collector: CollectorPort = {
    configure: async () => {
      calls.configured += 1;
    },
    take: async () => {
      calls.takes += 1;
      return { sessions: [], upTo: 0, dropped: 0 };
    },
    ack: async () => undefined,
    forget: async () => undefined,
    icons: async () => ({}),
  };
  return { collector, calls };
}

async function setUp() {
  const { store } = await openTestStore();
  const scheduler = new ManualScheduler();
  const { collector, calls } = fakeCollector();
  const service = startScreenTime({
    store,
    scheduler,
    collector,
    timeZone: () => 'UTC',
    announce: () => undefined,
  });
  return { store, scheduler, calls, service };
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
});
