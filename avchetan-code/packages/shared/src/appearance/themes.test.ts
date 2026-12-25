import { describe, expect, it } from 'vitest';
import { hardToRead } from './readability';
import { THEME_IDS } from './schema';
import { DEFAULT_THEME, fontFor, THEMES, themeFor } from './themes';

describe('themes', () => {
  it('has all six, each named by its id', () => {
    expect(Object.keys(THEMES)).toEqual([...THEME_IDS]);
    for (const id of THEME_IDS) expect(THEMES[id].id).toBe(id);
  });

  it.each(THEME_IDS.flatMap((id) => [[id, 'light'] as const, [id, 'dark'] as const]))(
    '%s %s keeps every text readable (WCAG AA)',
    (id, scheme) => {
      const failing = hardToRead(THEMES[id][scheme]).map(
        ({ id: pair, ratio, needed }) => `${pair}: ${ratio.toFixed(2)} < ${needed}`,
      );
      expect(failing).toEqual([]);
    },
  );

  it('gives the default for an unknown or missing theme', () => {
    expect(themeFor('journal').id).toBe('journal');
    expect(themeFor('neon').id).toBe(DEFAULT_THEME);
    expect(themeFor(undefined).id).toBe('classic');
  });

  it("gives the phone Inter in place of Windows' own font", () => {
    expect(fontFor('segoe-variable', 'pc')).toBe('segoe-variable');
    expect(fontFor('segoe-variable', 'phone')).toBe('inter');
    expect(fontFor('literata', 'phone')).toBe('literata');
  });
});
