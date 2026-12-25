import { THEMES } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { colourEditor } from './colour-editor';
import type { Colours } from './colours';

const none: Colours = { syncedColours: {}, ownColours: null, systemAccent: false };
const edit = (colours: Colours, scheme: 'light' | 'dark' = 'light') =>
  colourEditor({ theme: THEMES.calm, scheme, colours });

describe('colourEditor', () => {
  it('sets a colour, and the first swatch takes it away again', () => {
    const set = edit(none).setColour('accent', '#2f6f4f');
    expect(set).toEqual({ calm: { light: { accent: '#2f6f4f' } } });
    expect(edit({ ...none, syncedColours: set }).setColour('accent', null)).toEqual({});
  });

  it('changes one chart colour and keeps the theme’s other two', () => {
    const set = edit(none).setChartColour(1, '#aa3355');
    const chart = set.calm?.light?.chart;
    expect(chart).toEqual([THEMES.calm.light.chart[0], '#aa3355', THEMES.calm.light.chart[2]]);
    const editor = edit({ ...none, syncedColours: set });
    expect(editor.chartColour(0)).toBeUndefined();
    expect(editor.chartColour(1)).toBe('#aa3355');
    expect(editor.setChartColour(1, null)).toEqual({});
  });

  it('shows a warning once, under the colour you set', () => {
    const colours = { ...none, syncedColours: edit(none).setColour('inkMuted', '#d0d0d0') };
    const editor = edit(colours);
    expect(editor.problemsFor('inkMuted')).toEqual([
      'Muted text is hard to read on the background.',
      'Muted text is hard to read on panels.',
    ]);
    expect(editor.problemsFor('surface')).toEqual([]);
  });

  it('makes dark from light only when there are light colours of yours', () => {
    expect(edit(none, 'dark').makeDarkFromLight()).toBeUndefined();
    const colours = { ...none, syncedColours: edit(none).setColour('accent', '#2f6f4f') };
    const made = edit(colours, 'dark').makeDarkFromLight();
    expect(made?.calm?.dark?.accent).toMatch(/^#[0-9a-f]{6}$/);
    expect(made?.calm?.light?.accent).toBe('#2f6f4f');
  });

  it('resets light and dark, and changes this device’s own when it keeps them', () => {
    const own = { calm: { light: { ink: '#202020' }, dark: { ink: '#f0f0f0' } } };
    const editor = edit({ ...none, ownColours: own });
    expect(editor.ownHere).toBe(true);
    expect(editor.changed).toBe(true);
    expect(editor.yours).toEqual({ ink: '#202020' });
    expect(editor.reset()).toEqual({});
  });
});
