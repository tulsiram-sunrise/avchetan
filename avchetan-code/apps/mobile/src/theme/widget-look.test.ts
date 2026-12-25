import { THEME_IDS, THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { widgetLook } from './widget-look';

describe('widgetLook', () => {
  it("gives Android's colour parser a #RRGGBB for every colour of every theme", () => {
    for (const id of THEME_IDS) {
      const { mode, ...colours } = widgetLook(THEMES[id], 'system');
      expect(mode).toBe('system');
      for (const [key, value] of Object.entries(colours))
        expect(value, `${id} ${key}`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });

  it('takes light and dark from the theme, and keeps the mode', () => {
    const look = widgetLook(THEMES.bento, 'dark');
    expect(look.light_background).toBe(THEMES.bento.light.surfaceRaised.toLowerCase());
    expect(look.dark_accent).toBe(THEMES.bento.dark.accent.toLowerCase());
    expect(look.dark_onAccent).toBe(THEMES.bento.dark.onAccent.toLowerCase());
    expect(look.light_ink).toBe(THEMES.bento.light.ink.toLowerCase());
    expect(look.mode).toBe('dark');
  });
});

describe('widgetLook with see-through panels', () => {
  it("lays Mica's panel on its page colour", () => {
    const look = widgetLook(THEMES.mica, 'light');
    expect(look.light_background).not.toBe('#ffffff');
    expect(look.light_background).toMatch(/^#[0-9a-f]{6}$/);
  });
});
