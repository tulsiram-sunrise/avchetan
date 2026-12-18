import { describe, expect, it } from 'vitest';
import { isValidTimeZone } from './dates';
import { knownTimeZones } from './time-zones';

describe('knownTimeZones', () => {
  it('offers current names even where the engine lists only old ones', () => {
    const zones = knownTimeZones();
    expect(zones).toContain('Asia/Kolkata');
    expect(zones).toContain('Europe/London');
    expect(new Set(zones).size).toBe(zones.length);
    expect(zones.every(isValidTimeZone)).toBe(true);
  });
});
