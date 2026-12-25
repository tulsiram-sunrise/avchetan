import { describe, expect, it } from 'vitest';
import { paletteItems } from './palette-items';

describe('paletteItems', () => {
  it('lists every page and Settings tab when nothing is typed', () => {
    const labels = paletteItems('').map((item) => item.label);
    expect(labels.slice(0, 3)).toEqual(['Today', 'Tasks', 'Routines']);
    expect(labels).toContain('Screen time');
    expect(labels).toContain('Settings · Appearance');
    expect(labels).not.toContain('Search');
  });

  it('puts names that start with the words first, and always offers a search', () => {
    const items = paletteItems('tr');
    expect(items[0]?.label).toBe('Trends');
    expect(items.at(-1)).toMatchObject({ kind: 'search', text: 'tr' });
  });

  it('finds a Settings tab by any of its words', () => {
    expect(paletteItems('appear')[0]).toMatchObject({ kind: 'settings', tab: 'appearance' });
    expect(paletteItems('screen').map((item) => item.label)).toEqual([
      'Screen time',
      'Settings · Screen time',
      'Search for “screen”',
    ]);
  });

  it('offers only the search when no page fits', () => {
    expect(paletteItems('dentist')).toEqual([
      { kind: 'search', id: 'search', label: 'Search for “dentist”', text: 'dentist' },
    ]);
  });
});
