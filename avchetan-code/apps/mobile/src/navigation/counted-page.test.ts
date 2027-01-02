import { describe, expect, it } from 'vitest';
import { countedPage } from './counted-page';
import { MENU, PAGE_HREFS } from './menu';

describe('what a screen counts as', () => {
  it('counts every page of the More list that /open knows', () => {
    const pages = Object.entries(PAGE_HREFS).filter(([id, href]) => href && id !== 'settings');
    expect(pages.filter(([id, href]) => countedPage(String(href)) !== id)).toEqual([]);
  });

  it('counts each settings screen as Settings', () => {
    const screens = MENU.flatMap(({ items }) =>
      items.flatMap((item) => ('href' in item && item.id.startsWith('settings:') ? [item] : [])),
    );
    expect(screens.length).toBeGreaterThan(5);
    expect(screens.filter((item) => countedPage(String(item.href)) !== 'settings')).toEqual([]);
  });

  it('leaves out single entries and people, the capture sheet, the menu and grouped tabs', () => {
    for (const path of [
      '/log/1',
      '/people/1',
      '/project/1',
      '/capture',
      '/more',
      '/plan',
      '/insights',
    ])
      expect(countedPage(path)).toBeNull();
  });
});
