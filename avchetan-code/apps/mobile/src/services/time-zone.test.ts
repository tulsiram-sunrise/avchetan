import { saveTimeZone } from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import { systemTimeZone } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { knownTimeZones } from '../time-zones';
import { createCaptureService } from './capture';
import { appTimeZone, refreshTimeZone } from './time-zone';

describe('the phone’s time zone', () => {
  it('follows Android until a zone is chosen, and captures in the chosen one', async () => {
    const { store } = await openTestStore();
    await refreshTimeZone(store);
    expect(appTimeZone()).toBe(systemTimeZone());

    await saveTimeZone(store, 'Pacific/Auckland');
    await refreshTimeZone(store);
    const rawLog = await createCaptureService(store).capture('walked for 20 minutes');
    expect(rawLog.capturedTz).toBe('Pacific/Auckland');

    await saveTimeZone(store, null);
    await refreshTimeZone(store);
    expect(appTimeZone()).toBe(systemTimeZone());
  });

  it('lists zones to choose from', () => {
    expect(knownTimeZones()).toContain('Asia/Kolkata');
  });
});
