import { describe, expect, it, vi } from 'vitest';
import { planOpen, planPage, planPageWords } from './open';
import { editDistance, PAGES, type Place, rankPlaces } from './pages';
import { parseCommand } from './parse';
import { opensPage } from './registry';

const SETTINGS_TABS: Place[] = [
  { id: 'settings:appearance', name: 'Settings · Appearance', words: ['theme'] },
  { id: 'settings:screen-time', name: 'Settings · Screen time', words: [] },
  { id: 'settings:ai', name: 'Settings · AI models', words: ['ai'] },
];

function deps(platform: 'pc' | 'phone' = 'pc') {
  const open = vi.fn(async (_id: string, _text: string) => {});
  return { platform, places: [...PAGES, ...SETTINGS_TABS], open };
}

describe('editDistance', () => {
  it('counts a swap of two letters as one', () => {
    expect(editDistance('trnds', 'trends')).toBe(1);
    expect(editDistance('apperance', 'appearance')).toBe(1);
    expect(editDistance('tsaks', 'tasks')).toBe(1);
  });
});

describe('rankPlaces', () => {
  it('forgives typos in longer words, never in short ones', () => {
    expect(rankPlaces('trnds', PAGES)[0]?.place.id).toBe('trends');
    expect(rankPlaces('peple', PAGES)[0]?.place.id).toBe('people');
    expect(rankPlaces('tgs', PAGES)).toEqual([]);
  });

  it('needs every typed word to fit, so a tab beats the page of the same name', () => {
    const places = [...PAGES, ...SETTINGS_TABS];
    expect(rankPlaces('settings screen time', places)[0]?.place.id).toBe('settings:screen-time');
    expect(rankPlaces('screen time', places)[0]?.place.id).toBe('screen-time');
    expect(rankPlaces('settings', places)[0]?.place.id).toBe('settings');
  });

  it('knows other names: days for Today, chores for Routines', () => {
    expect(rankPlaces('days', PAGES)[0]?.place.id).toBe('today');
    expect(rankPlaces('chores', PAGES)[0]?.place.id).toBe('routines');
  });

  it('finds a page by its hint, below one with the word in its name, and without typos', () => {
    const places: Place[] = [
      { id: 'data', name: 'Your data', words: [], hint: 'Export everything, and daily backups.' },
      { id: 'brief', name: 'Daily brief', words: [] },
    ];
    expect(rankPlaces('daily', places).map(({ place }) => place.id)).toEqual(['brief', 'data']);
    expect(rankPlaces('back', places)[0]?.place.id).toBe('data');
    expect(rankPlaces('bakcups', places)).toEqual([]);
  });
});

describe('planOpen', () => {
  it('opens the one page that fits best, typo and all', async () => {
    const d = deps();
    const plan = planOpen(d, 'apperance');
    expect(plan).toMatchObject({ kind: 'run', label: 'Open Settings · Appearance' });
    if (plan.kind !== 'run') throw new Error('expected run');
    expect(await plan.run()).toEqual({ message: 'Opened Settings · Appearance', undo: null });
    expect(d.open).toHaveBeenCalledWith('settings:appearance', '');
  });

  it('offers a pick while the start fits several pages', () => {
    const plan = planOpen(deps(), 't');
    expect(plan.kind).toBe('choose');
    if (plan.kind !== 'choose') throw new Error('expected choose');
    expect(plan.options.map((option) => option.key)).toEqual(
      expect.arrayContaining(['today', 'tasks', 'trends', 'tags']),
    );
  });

  it('says when a page is on the other app, and when nothing fits', () => {
    expect(planOpen(deps('phone'), 'review')).toMatchObject({
      kind: 'error',
      message: 'Review is on the PC only for now',
    });
    expect(planOpen(deps(), 'zebra')).toMatchObject({ kind: 'error', code: 'command_no_match' });
    expect(planOpen(deps(), ' ').kind).toBe('hint');
  });
});

describe('the short commands', () => {
  it('open their page; /search takes the words along', async () => {
    const d = deps();
    const plan = planPage(d, 'search', 'plumber');
    expect(plan).toMatchObject({ kind: 'run', label: 'Search for “plumber”' });
    if (plan.kind === 'run') await plan.run();
    expect(d.open).toHaveBeenCalledWith('search', 'plumber');
    expect(planPage(d, 'trends', '')).toMatchObject({ kind: 'run', label: 'Open Trends' });
  });

  it('take /days as Today, and only open (so the AI reading needs no second Enter)', () => {
    expect(parseCommand('/days')?.command).toBe('today');
    for (const name of ['open', 'today', 'tasks', 'people', 'search', 'trends'] as const)
      expect(opensPage(name)).toBe(true);
    for (const name of ['done', 'undo', 'settings', 'lock'] as const)
      expect(opensPage(name)).toBe(false);
  });
});

describe('planPageWords', () => {
  it('opens the page an unknown command word names, as /open would', async () => {
    const d = deps();
    const plan = planPageWords(d, 'setting appearance');
    expect(plan).toMatchObject({ kind: 'run', label: 'Open Settings · Appearance' });
    if (plan?.kind === 'run') await plan.run();
    expect(d.open).toHaveBeenCalledWith('settings:appearance', '');
  });

  it('leaves words that are not all page names to the AI', () => {
    expect(planPageWords(deps(), 'finish the plumber thing')).toBeNull();
    expect(planPageWords(deps(), 'remind me tomorrow at six')).toBeNull();
  });
});
