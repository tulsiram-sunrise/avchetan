import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite } from '../writes/actions';
import {
  loadAppearance,
  saveDeviceAppearance,
  shownLayout,
  shownScheme,
  shownTheme,
} from './appearance';

async function setup() {
  const { store } = await openTestStore();
  const context = { store, today: () => '2026-12-25', textSource: 'desktop_text' as const };
  return { store, context };
}

describe('appearance', () => {
  it('starts on Classic, its own layout, following the system', async () => {
    const { store } = await setup();
    const appearance = await loadAppearance(store);
    expect(shownTheme(appearance).id).toBe('classic');
    expect(shownLayout(appearance, 'pc')).toBe('flat-sidebar');
    expect(appearance.mode).toBe('system');
  });

  it('shows the synced theme, with the layout that comes with it', async () => {
    const { store, context } = await setup();
    await runWrite(context, 'appearance.setTheme', { theme: 'bento' });
    const appearance = await loadAppearance(store);
    expect(shownTheme(appearance).id).toBe('bento');
    expect(shownLayout(appearance, 'pc')).toBe('icon-rail');
    expect(shownLayout(appearance, 'phone')).toBe('top-tabs');
  });

  it("keeps this device's own theme and layout over the synced theme", async () => {
    const { store, context } = await setup();
    await saveDeviceAppearance(store, { ownTheme: 'journal', layout: 'grouped-sidebar' });
    await runWrite(context, 'appearance.setTheme', { theme: 'focus' });
    const appearance = await loadAppearance(store);
    expect(appearance.syncedTheme).toBe('focus');
    expect(shownTheme(appearance).id).toBe('journal');
    expect(shownLayout(appearance, 'pc')).toBe('grouped-sidebar');
  });

  it("goes back to the synced theme and the theme's own layout when cleared", async () => {
    const { store, context } = await setup();
    await runWrite(context, 'appearance.setTheme', { theme: 'calm' });
    await saveDeviceAppearance(store, { ownTheme: 'bento', layout: 'top-tabs', mode: 'dark' });
    await saveDeviceAppearance(store, { ownTheme: null, layout: null });
    const appearance = await loadAppearance(store);
    expect(appearance).toMatchObject({ ownTheme: null, layout: null, mode: 'dark' });
    expect(shownTheme(appearance).id).toBe('calm');
    expect(shownLayout(appearance, 'pc')).toBe('grouped-sidebar');
  });

  it('starts Comfortable and keeps Compact for this device', async () => {
    const { store } = await setup();
    expect((await loadAppearance(store)).density).toBe('comfortable');
    await saveDeviceAppearance(store, { density: 'compact' });
    expect((await loadAppearance(store)).density).toBe('compact');
  });

  it('refuses a theme that does not exist', async () => {
    const { context } = await setup();
    await expect(
      runWrite(context, 'appearance.setTheme', { theme: 'neon' as 'calm' }),
    ).rejects.toThrow();
  });

  it('takes light or dark from the system only on System', () => {
    expect(shownScheme('system', 'dark')).toBe('dark');
    expect(shownScheme('light', 'dark')).toBe('light');
    expect(shownScheme('dark', 'light')).toBe('dark');
  });
});
