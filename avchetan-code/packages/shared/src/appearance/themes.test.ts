import { describe, expect, it } from 'vitest';
import { contrastRatio, flatten } from './contrast';
import { type Palette, THEME_IDS } from './schema';
import { DEFAULT_THEME, fontFor, THEMES, themeFor } from './themes';

const TEXT = 4.5; // WCAG AA, body text
const CONTROL = 3; // WCAG AA, large text and the edges of controls

/** Every pairing a page uses, with each colour laid over what is behind it. */
function pairs(p: Palette): [string, number, number][] {
  const page = flatten(p.surface);
  const card = flatten(p.surfaceRaised, p.surface);
  const inset = flatten(p.surfaceSubtle, p.surfaceRaised, p.surface);
  const selected = flatten(p.accentSoft, p.surfaceRaised, p.surface);
  const on = (color: string, back: typeof page) => contrastRatio(flatten(color), back);
  return [
    ['ink on page', on(p.ink, page), TEXT],
    ['ink on card', on(p.ink, card), TEXT],
    ['ink on inset', on(p.ink, inset), TEXT],
    ['ink on selected', on(p.ink, selected), TEXT],
    ['muted on page', on(p.inkMuted, page), TEXT],
    ['muted on card', on(p.inkMuted, card), TEXT],
    ['accent text on page', on(p.accent, page), TEXT],
    ['accent text on card', on(p.accent, card), TEXT],
    ['accent text on selected', on(p.accent, selected), TEXT],
    ['danger text on card', on(p.danger, card), TEXT],
    ['warn text on card', on(p.warn, card), TEXT],
    ['ok text on card', on(p.ok, card), TEXT],
    ['label on danger', contrastRatio(flatten(p.onDanger), flatten(p.danger)), TEXT],
    ['label on accent', contrastRatio(flatten(p.onAccent), flatten(p.accent)), TEXT],
    ['accent control on page', on(p.accent, page), CONTROL],
    ...(p.tiles ?? []).map((tile, i): [string, number, number] => [
      `ink on tile ${i + 1}`,
      on(p.ink, flatten(tile)),
      TEXT,
    ]),
    ...(p.tiles ?? []).map((tile, i): [string, number, number] => [
      `muted on tile ${i + 1}`,
      on(p.inkMuted, flatten(tile)),
      TEXT,
    ]),
  ];
}

describe('themes', () => {
  it('has all six, each named by its id', () => {
    expect(Object.keys(THEMES)).toEqual([...THEME_IDS]);
    for (const id of THEME_IDS) expect(THEMES[id].id).toBe(id);
  });

  it.each(THEME_IDS.flatMap((id) => [[id, 'light'] as const, [id, 'dark'] as const]))(
    '%s %s keeps every text readable (WCAG AA)',
    (id, scheme) => {
      const failing = pairs(THEMES[id][scheme])
        .filter(([, ratio, needed]) => ratio < needed)
        .map(([name, ratio, needed]) => `${name}: ${ratio.toFixed(2)} < ${needed}`);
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
