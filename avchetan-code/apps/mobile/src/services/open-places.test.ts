import { rankPlaces } from '@avchetan/core';
import { describe, expect, it, vi } from 'vitest';
import { PHONE_PLACES, pageName } from './open-places';

vi.mock('expo-router', () => ({ router: {} }));

describe('pageName', () => {
  it('names a page of this phone, and a PC Settings page by the closest one', () => {
    expect(pageName('screen-time')).toBe('Screen time');
    expect(pageName('settings:ai')).toBe('Settings · AI models');
    expect(pageName('settings:hub')).toBe('Settings · Sync');
    expect(pageName('settings:general')).toBe('Settings · general');
  });
});

describe('the phone’s places', () => {
  it.each([
    ['taught', 'settings:taught'],
    ['settings:capture', 'settings:taught'],
    ['settings:privacy', 'settings:app-lock'],
    ['settings:screen', 'settings:screen-time'],
    ['search', 'search'],
    ['log', 'settings:log'],
  ])('/open %s finds one page', (text, id) => {
    const [best, second] = rankPlaces(text, PHONE_PLACES);
    expect(best?.place.id).toBe(id);
    expect(second?.score ?? 0).toBeLessThan(best?.score ?? 0);
  });
});
