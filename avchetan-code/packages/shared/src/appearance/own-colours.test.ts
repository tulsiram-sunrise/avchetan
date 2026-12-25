import { describe, expect, it } from 'vitest';
import {
  makeDarkFromLight,
  OWN_COLOUR_ROLES,
  ownColoursSchema,
  ownPaletteFor,
  withOwnColours,
} from './own-colours';
import { hardToRead } from './readability';
import { paletteSchema, THEME_IDS } from './schema';
import { swatchesFor } from './swatches';
import { THEMES } from './themes';

const SCHEMES = THEME_IDS.flatMap((id) => [[id, false] as const, [id, true] as const]);

describe('withOwnColours', () => {
  it.each(SCHEMES)('leaves %s (dark: %s) as it is with nothing set', (id, dark) => {
    const base = dark ? THEMES[id].dark : THEMES[id].light;
    expect(withOwnColours(base, undefined, dark)).toBe(base);
    expect(withOwnColours(base, {}, dark)).toBe(base);
  });

  it.each(SCHEMES)('keeps %s (dark: %s) a valid palette with every colour set', (id, dark) => {
    const base = dark ? THEMES[id].dark : THEMES[id].light;
    const palette = withOwnColours(
      base,
      {
        accent: '#7a3fb0',
        surface: dark ? '#14121a' : '#faf7f2',
        surfaceRaised: dark ? '#201d28' : '#ffffff',
        ink: dark ? '#efeaf5' : '#1d1a22',
        inkMuted: dark ? '#a7a0b2' : '#5e5866',
        chart: ['#7a3fb0', '#b07ad6', '#dcc6ef'],
      },
      dark,
    );
    expect(paletteSchema.safeParse(palette).success).toBe(true);
    expect(palette.chart).toEqual(['#7a3fb0', '#b07ad6', '#dcc6ef']);
  });

  it('works out the label on a new accent so it reads', () => {
    const light = withOwnColours(THEMES.classic.light, { accent: '#f2c94c' }, false);
    expect(light.onAccent).toBe('#101418');
    const dark = withOwnColours(THEMES.classic.dark, { accent: '#2a2f8f' }, true);
    expect(dark.onAccent).toBe('#ffffff');
    expect(hardToRead(dark).map((p) => p.id)).not.toContain('label-on-accent');
  });

  it("keeps the theme's insets and lines when only the accent changes", () => {
    const base = THEMES.journal.light;
    const palette = withOwnColours(base, { accent: '#2f6f4f' }, false);
    expect(palette.surfaceSubtle).toBe(base.surfaceSubtle);
    expect(palette.line).toBe(base.line);
    expect(palette.accentSoft).not.toBe(base.accentSoft);
  });

  it('says which pairing a hard-to-read colour breaks, under that colour', () => {
    const palette = withOwnColours(THEMES.classic.light, { inkMuted: '#cccccc' }, false);
    const problems = hardToRead(palette);
    expect(problems.map((p) => p.id)).toEqual(['muted-on-page', 'muted-on-card']);
    expect(problems[1]?.message).toBe('Muted text is hard to read on panels.');
    expect(problems[1]?.roles).toContain('inkMuted');
  });
});

describe('makeDarkFromLight', () => {
  it.each(THEME_IDS)('makes dark colours that read on %s, from light ones', (id) => {
    const light = {
      accent: '#1f5fa8',
      surface: '#f4f1ea',
      surfaceRaised: '#fffdf8',
      ink: '#2a2620',
      inkMuted: '#6b6459',
      chart: ['#1f5fa8', '#5b8fd0', '#b9cfea'] as [string, string, string],
    };
    const dark = makeDarkFromLight(light, THEMES[id].dark);
    const palette = withOwnColours(THEMES[id].dark, dark, true);
    expect(hardToRead(palette)).toEqual([]);
  });

  it("leaves a colour you didn't set to the theme's own dark one", () => {
    expect(makeDarkFromLight({ accent: '#1f5fa8' }, THEMES.calm.dark)).toEqual({
      accent: expect.stringMatching(/^#[0-9a-f]{6}$/),
    });
  });
});

describe('ownColoursSchema', () => {
  it('keeps what it can read and drops a broken colour alone', () => {
    const read = ownColoursSchema.parse({
      calm: { light: { accent: '#AA3355', ink: 'blue' }, dark: 'oops' },
      neon: { light: { accent: '#00ff00' } },
    });
    expect(ownPaletteFor(read, 'calm', false)).toEqual({ accent: '#aa3355', ink: undefined });
    expect(ownPaletteFor(read, 'calm', true)).toBeUndefined();
    // A theme only a newer device knows passes through, so saving here keeps it.
    expect(read).toHaveProperty('neon');
  });

  it("fits every theme's colours in a preference (4,096 characters)", () => {
    const palette = {
      accent: '#123456',
      surface: '#123456',
      surfaceRaised: '#123456',
      ink: '#123456',
      inkMuted: '#123456',
      chart: ['#123456', '#123456', '#123456'],
    };
    const all = Object.fromEntries(THEME_IDS.map((id) => [id, { light: palette, dark: palette }]));
    expect(JSON.stringify(ownColoursSchema.parse(all)).length).toBeLessThan(4096);
  });
});

describe('swatchesFor', () => {
  it.each(SCHEMES)('gives %s (dark: %s) eleven different colours for each', (id, dark) => {
    const palette = dark ? THEMES[id].dark : THEMES[id].light;
    for (const role of [...OWN_COLOUR_ROLES, 'chart'] as const) {
      const swatches = swatchesFor(palette, role);
      expect(swatches).toHaveLength(11);
      expect(new Set(swatches).size).toBe(11);
      for (const swatch of swatches) expect(swatch).toMatch(/^#[0-9a-f]{6}$/);
    }
  });
});

describe('swatchesFor, readable', () => {
  it.each(SCHEMES)('offers %s (dark: %s) text and accents that read', (id, dark) => {
    const base = dark ? THEMES[id].dark : THEMES[id].light;
    for (const role of ['accent', 'ink', 'inkMuted'] as const) {
      for (const swatch of swatchesFor(base, role)) {
        const palette = withOwnColours(base, { [role]: swatch }, dark);
        const failing = hardToRead(palette)
          .filter((p) => p.roles.includes(role))
          .map((p) => `${role} ${swatch}: ${p.id} ${p.ratio.toFixed(2)}`);
        expect(failing).toEqual([]);
      }
    }
  });
});
