import { openTestStore } from '@avchetan/db/testing';
import { THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { runWrite } from '../writes/actions';
import { loadAppearance } from './appearance';
import { colourEditor } from './colour-editor';
import { saveDeviceColours, shownPalette, withThemeColours } from './colours';

async function setup() {
  const { store } = await openTestStore();
  const context = { store, today: () => '2026-12-25', textSource: 'desktop_text' as const };
  return { store, context };
}

describe('your own colours', () => {
  it("draws with the theme's own colours until you change one", async () => {
    const { store } = await setup();
    const appearance = await loadAppearance(store);
    expect(appearance).toMatchObject({ syncedColours: {}, ownColours: null, systemAccent: false });
    expect(shownPalette(THEMES.calm, 'light', appearance)).toBe(THEMES.calm.light);
  });

  it('syncs the colours you set and draws with them', async () => {
    const { store, context } = await setup();
    const colours = withThemeColours({}, 'calm', false, { accent: '#2f6f4f' });
    await runWrite(context, 'appearance.setColours', { colours });
    const appearance = await loadAppearance(store);
    expect(appearance.syncedColours).toEqual({ calm: { light: { accent: '#2f6f4f' } } });
    expect(shownPalette(THEMES.calm, 'light', appearance).accent).toBe('#2f6f4f');
    // Dark, and the other themes, keep their own.
    expect(shownPalette(THEMES.calm, 'dark', appearance)).toBe(THEMES.calm.dark);
    expect(shownPalette(THEMES.focus, 'light', appearance)).toBe(THEMES.focus.light);
  });

  it("keeps this device's own colours over the synced ones, until cleared", async () => {
    const { store, context } = await setup();
    await runWrite(context, 'appearance.setColours', {
      colours: { bento: { light: { accent: '#aa3355' } } },
    });
    await saveDeviceColours(store, { ownColours: { bento: { light: { accent: '#3355aa' } } } });
    let appearance = await loadAppearance(store);
    expect(shownPalette(THEMES.bento, 'light', appearance).accent).toBe('#3355aa');
    await saveDeviceColours(store, { ownColours: null });
    appearance = await loadAppearance(store);
    expect(shownPalette(THEMES.bento, 'light', appearance).accent).toBe('#aa3355');
  });

  it("uses the system's accent only when this device follows it", async () => {
    const { store } = await setup();
    let appearance = await loadAppearance(store);
    expect(shownPalette(THEMES.classic, 'light', appearance, '#0067C0').accent).toBe(
      THEMES.classic.light.accent,
    );
    await saveDeviceColours(store, { systemAccent: true });
    appearance = await loadAppearance(store);
    expect(shownPalette(THEMES.classic, 'light', appearance, '#0067C0').accent).toBe('#0067c0');
    // No colour read from the system yet: the theme's (or yours).
    expect(shownPalette(THEMES.classic, 'light', appearance, null).accent).toBe(
      THEMES.classic.light.accent,
    );
  });

  it("takes one colour back to the theme's and keeps your others", async () => {
    // A taken-away colour was once left as an undefined field, which JSON can't hold.
    const { store, context } = await setup();
    const editor = async () =>
      colourEditor({
        theme: THEMES.classic,
        scheme: 'light',
        colours: await loadAppearance(store),
      });
    const save = (colours: object) => runWrite(context, 'appearance.setColours', { colours });
    await save((await editor()).setColour('accent', '#ae421c'));
    await save((await editor()).setColour('inkMuted', '#cccccc'));
    await save((await editor()).setColour('inkMuted', null));
    expect((await loadAppearance(store)).syncedColours).toEqual({
      classic: { light: { accent: '#ae421c' } },
    });
  });

  it('takes a theme out when Reset leaves it with nothing', () => {
    const one = withThemeColours({}, 'mica', true, { ink: '#f0f0f0' });
    expect(one).toEqual({ mica: { dark: { ink: '#f0f0f0' } } });
    expect(withThemeColours(one, 'mica', true, undefined)).toEqual({});
  });

  it('refuses colours it cannot hold', async () => {
    const { context } = await setup();
    await expect(
      runWrite(context, 'appearance.setColours', { colours: 'red' as never }),
    ).rejects.toThrow();
  });
});
