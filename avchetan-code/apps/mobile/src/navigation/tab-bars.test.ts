import { existsSync } from 'node:fs';
import { LAYOUT_IDS } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { TAB_BAR_LABELS, TAB_BARS, TAB_NAMES } from './tab-bars';

describe('the tab bars', () => {
  it.each(LAYOUT_IDS)(
    '%s starts on Today, ends on the list of everything, and has 4 or 5 tabs',
    (layout) => {
      const { tabs } = TAB_BARS[layout];
      expect(tabs[0]).toBe('index');
      expect(tabs.at(-1)).toBe('more');
      expect(tabs.length).toBeGreaterThanOrEqual(4);
      expect(tabs.length).toBeLessThanOrEqual(5);
      expect(new Set(tabs).size).toBe(tabs.length);
      expect(TAB_BAR_LABELS[layout]).toBeTruthy();
    },
  );

  it('every tab is a screen in app/(tabs)', () => {
    for (const name of TAB_NAMES) {
      expect(existsSync(new URL(`../../app/(tabs)/${name}.tsx`, import.meta.url)), name).toBe(true);
    }
  });
});
