import { describe, expect, it } from 'vitest';
import { MENU } from '../navigation/menu';
import { searchMenu } from './menu-search';

const found = (typed: string) =>
  searchMenu(typed).map(({ item, settings }) => [item.title, ...settings]);

describe('searchMenu', () => {
  it('finds what the spec’s table says (docs/product/more-search.md)', () => {
    expect(found('backup')).toEqual([['Your data', 'Backups']]);
    expect(found('evening')).toEqual([['Daily brief', 'Evening reminder']]);
    expect(found('apearance')).toEqual([['Appearance']]);
    expect(found('dentist')).toEqual([]);
  });

  it('finds every page first by its own name', () => {
    for (const item of MENU.flatMap((group) => group.items))
      expect(found(item.title)[0]?.[0]).toBe(item.title);
  });

  it('finds every setting by its own name', () => {
    for (const item of MENU.flatMap((group) => group.items))
      for (const { name } of item.settings)
        expect(searchMenu(name).find((each) => each.item === item)?.settings, name).toContain(name);
  });

  it('shows an item once, with each of its settings that fit', () => {
    expect(found('colours')[0]).toEqual([
      'Appearance',
      'Colours',
      'Use different colours on this phone',
      "Follow Android's wallpaper colour",
    ]);
  });

  it('takes a page’s word and a setting’s together, but not a page’s alone', () => {
    expect(found('brief reminder')).toEqual([['Daily brief', 'Evening reminder']]);
    expect(found('sync')[0]).toEqual(['Sync']);
  });

  it('takes a group’s name, and finds nothing for spaces or marks', () => {
    expect(found('settings appearance')).toEqual([['Appearance']]);
    expect(found('library')).toEqual([['Projects'], ['Tags']]);
    expect(found('  ')).toEqual([]);
    expect(found('?')).toEqual([]);
  });
});
