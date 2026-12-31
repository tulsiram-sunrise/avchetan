import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { RecipeStep } from '@avchetan/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { checkCommand } from '../commands/taught/draft';
import { metricChoice } from '../normalize/metric-edit';
import { checkShortcut, shortcutDraft, withRows } from '../shortcuts/draft';
import { tryRecipe } from './try-recipe';

// The examples people copy from docs/user-guide/teach-avchetan.md: they must work as it says.
const COMMANDS: [name: string, steps: RecipeStep[], typed: string, lines: string[]][] = [
  [
    'standup',
    [
      { do: 'show', what: 'tasks_done', when: 'yesterday' },
      { do: 'show', what: 'tasks_due', when: 'today' },
    ],
    '',
    [expect.stringMatching(/done/i), expect.stringMatching(/due/i)],
  ],
  [
    'leaving',
    [
      { do: 'log', text: 'Left the office #work' },
      { do: 'add_task', title: 'Pack lunch', due: 'tomorrow' },
      { do: 'sync' },
    ],
    '',
    [
      'Log “Left the office #work”',
      'Add task “Pack lunch”, due tomorrow',
      expect.stringMatching(/^Sync/),
    ],
  ],
  [
    'bug',
    [{ do: 'add_task', title: 'Fix: {words}', due: null }],
    'login page is slow',
    ['Add task “Fix: login page is slow”'],
  ],
  [
    'called',
    [
      { do: 'log', text: 'Called {words}' },
      { do: 'done', words: 'call {words}' },
    ],
    'Asha',
    ['Log “Called Asha”', 'Done: Call Asha about the lease'],
  ],
  [
    'week',
    [{ do: 'show', what: 'entries', when: 'last_7_days', words: null, tag: 'health' }],
    '',
    [expect.stringMatching(/health/)],
  ],
  [
    'bye',
    [{ do: 'brief' }, { do: 'lock' }],
    '',
    [expect.anything(), expect.stringMatching(/^Lock/)],
  ],
];

const SHORTCUTS: [
  word: string,
  title: string,
  key: string | null,
  value: string,
  typed: string,
  line: string,
][] = [
  ['gym', 'Workout', 'duration_min', '60', 'gym 45', 'Log Workout · Duration: 45 min · Health'],
  ['run', 'Running', 'distance_km', '5', 'run 7.5', 'Log Running · Distance: 7.5 km · Health'],
  ['pill', 'Took medicine', null, '', 'pill', 'Log Took medicine · Health'],
];

let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
  await store.write((tx) =>
    store.repos.tasks.create(tx, { title: 'Call Asha about the lease', dueDate: null }),
  );
});

const deps = () => ({
  store,
  today: () => '2026-12-31',
  timeZone: () => 'UTC' as const,
  device: 'PC' as const,
  places: [],
});

describe('the guide’s examples', () => {
  it.each(COMMANDS)('/%s', async (name, steps, typed, lines) => {
    const checked = checkCommand({ name, steps });
    if (!checked.ok) throw new Error(JSON.stringify(checked));
    const tried = await tryRecipe(deps(), { kind: 'command', name, body: checked.body }, typed);
    expect(tried.problem).toBeFalsy();
    expect(tried.lines.map(({ text }) => text)).toEqual(lines);
  });

  it.each(SHORTCUTS)('%s', async (word, title, key, value, typed, line) => {
    const draft = { ...shortcutDraft(word), title, categoryId: seedCategoryId('health') };
    const checked = checkShortcut(withRows(draft, key ? [{ key, value }] : []));
    if (!checked.ok) throw new Error(JSON.stringify(checked));
    const { name, body } = checked;
    const tried = await tryRecipe(deps(), { kind: 'shortcut', name, body }, typed);
    expect(tried.lines.map(({ text }) => text)).toEqual([line]);
  });

  it('names the numbers as the form does', () => {
    expect(metricChoice('duration_min').label).toBe('Duration');
    expect(metricChoice('distance_km').label).toBe('Distance');
  });
});
