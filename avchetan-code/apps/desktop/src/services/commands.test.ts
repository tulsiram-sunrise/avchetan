import {
  type CommandOutcome,
  type CommandPlan,
  createUndoStack,
  parseCommand,
  planOpen,
  rememberCapture,
} from '@avchetan/core';
import { type ClientStore, listOutbox, type Task } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writeContext } from './actions';
import { type CommandDeps, planCommand, settingsTabFor } from './commands';
import { PC_PLACES } from './open-places';

let store: ClientStore;
let deps: CommandDeps;
let lockStatus = { configured: true, enabled: true, locked: false };

beforeEach(async () => {
  ({ store } = await openTestStore());
  deps = {
    store,
    write: writeContext(store),
    words: { device: 'PC', syncPlace: 'Settings → Hub & sync → Sync' },
    today: () => '2026-11-07',
    timeZone: () => 'UTC',
    captured: vi.fn(),
    makeBrief: vi.fn(async () => 'made' as const),
    syncNow: vi.fn(async () => 'synced' as const),
    openDays: vi.fn(async () => {}),
    changed: vi.fn(),
    undo: createUndoStack(),
    lock: {
      status: vi.fn(async () => lockStatus),
      unlock: vi.fn(async () => {
        lockStatus = { ...lockStatus, locked: false };
        return 'verified' as const;
      }),
      lockNow: vi.fn(async () => {
        lockStatus = { ...lockStatus, locked: lockStatus.enabled };
        return lockStatus;
      }),
    },
    openSettings: vi.fn(async () => {}),
    openSearch: vi.fn(async () => {}),
    openPage: vi.fn(async () => {}),
    openTeach: vi.fn(async () => {}),
    openPlan: vi.fn(async () => {}),
  };
  lockStatus = { configured: true, enabled: true, locked: false };
});

const addTask = (title: string) => store.write((tx) => store.repos.tasks.create(tx, { title }));
const open = () => store.queries.openTasks(store.db);

async function plan(text: string, tasks?: Task[]): Promise<CommandPlan> {
  const parsed = parseCommand(text);
  if (!parsed) throw new Error('not a command');
  return planCommand(deps, parsed, tasks ?? (await open()));
}

async function run(text: string): Promise<CommandOutcome> {
  const planned = await plan(text);
  if (planned.kind !== 'run') throw new Error(`expected a run plan, got ${planned.kind}`);
  return planned.run();
}

describe('/done', () => {
  it('says which task Enter will finish, then finishes it and can undo', async () => {
    const task = await addTask('Call the plumber about the tap');
    expect(await plan('/done plumb')).toMatchObject({
      kind: 'run',
      label: 'Done: Call the plumber about the tap',
    });

    const outcome = await run('/done plumb');
    expect(outcome.message).toBe('Done: Call the plumber about the tap');
    expect(await open()).toEqual([]);
    // Written through the repository, so it syncs like any edit.
    expect((await listOutbox(store.db)).some((entry) => entry.recordId === task.id)).toBe(true);
    expect(deps.changed).toHaveBeenCalled();

    expect(await outcome.undo?.()).toBe('Reopened: Call the plumber about the tap');
    expect(await open()).toMatchObject([{ id: task.id }]);
  });

  it('lets the person pick when tasks match equally', async () => {
    await addTask('Call mum');
    await addTask('Call the bank');
    const planned = await plan('/done call');
    expect(planned.kind).toBe('choose');
    if (planned.kind !== 'choose') return;
    await planned.options[1]?.run();
    expect((await open()).map((task) => task.title)).toEqual([planned.options[0]?.label]);
  });

  it('changes nothing when no task matches, and says so', async () => {
    await addTask('Call mum');
    expect(await plan('/done dentist')).toMatchObject({
      kind: 'error',
      code: 'command_no_match',
    });
    expect(await plan('/done')).toMatchObject({ kind: 'hint' });
  });
});

describe('/undo', () => {
  it('undoes the last change, then has nothing left', async () => {
    await addTask('Water the plants');
    await run('/done water');
    expect(await open()).toEqual([]);

    expect(await plan('/undo')).toMatchObject({ label: 'Undo: reopen “Water the plants”' });
    expect((await run('/undo')).message).toBe('Reopened: Water the plants');
    expect(await open()).toHaveLength(1);
    expect(await plan('/undo')).toEqual({
      kind: 'hint',
      text: 'Nothing to undo since Avchetan started',
    });
  });

  it('deletes the last entry saved from the capture box, with what the AI made from it', async () => {
    const rawLog = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Bought a bag of oranges for the office party on Friday',
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    rememberCapture(deps, rawLog);
    expect(await plan('/undo')).toMatchObject({
      label: 'Undo: delete “Bought a bag of oranges for the office p…”',
    });
    expect((await run('/undo')).message).toBe(
      'Deleted: “Bought a bag of oranges for the office p…”',
    );
    const row = await store.db.query.rawLogs.findFirst({
      where: (logs, { eq }) => eq(logs.id, rawLog.id),
    });
    expect(row?.deletedAt).not.toBeNull();
    // A soft delete through the repository, so it syncs.
    expect((await listOutbox(store.db)).some((entry) => entry.recordId === rawLog.id)).toBe(true);
    expect(deps.changed).toHaveBeenCalled();
  });

  it('undoes what its line named, even if something was saved since', async () => {
    await addTask('Water the plants');
    await run('/done water');
    const shown = await plan('/undo');
    expect(shown).toMatchObject({ label: 'Undo: reopen “Water the plants”' });
    const rawLog = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Tea',
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    rememberCapture(deps, rawLog);

    if (shown.kind !== 'run') throw new Error('expected a run plan');
    expect((await shown.run()).message).toBe('Reopened: Water the plants');
    // The entry saved since is still there to undo.
    expect(await plan('/undo')).toMatchObject({ label: 'Undo: delete “Tea”' });
  });

  it('keeps a change on the list when its undo fails', async () => {
    let fail = true;
    deps.undo.push({
      label: 'flaky',
      undo: async () => {
        if (fail) throw new Error('disk busy');
        return 'Undone';
      },
    });
    await expect(run('/undo')).rejects.toThrow('disk busy');
    expect(await plan('/undo')).toMatchObject({ label: 'Undo: flaky' });
    fail = false;
    expect((await run('/undo')).message).toBe('Undone');
    expect(deps.undo.size).toBe(0);
  });

  it('undoes the newest first: an entry saved after a /done', async () => {
    await addTask('Water the plants');
    await run('/done water');
    const rawLog = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Tea',
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    rememberCapture(deps, rawLog);
    expect((await run('/undo')).message).toBe('Deleted: “Tea”');
    expect((await run('/undo')).message).toBe('Reopened: Water the plants');
  });
});

describe('/find', () => {
  it('asks for words, then opens Search with them', async () => {
    expect(await plan('/find')).toMatchObject({ kind: 'hint' });
    expect((await run('/find dentist visit')).message).toBe('Opened Search');
    expect(deps.openSearch).toHaveBeenCalledWith('dentist visit');
  });
});

describe('/settings', () => {
  it('opens Settings, or the tab named', async () => {
    expect(await plan('/settings')).toMatchObject({ kind: 'run', label: 'Open Settings' });
    expect((await run('/settings priv')).message).toBe('Opened Settings → Privacy');
    expect(deps.openSettings).toHaveBeenCalledWith('privacy');
    expect(await plan('/settings nowhere')).toMatchObject({ kind: 'error' });
  });

  it('reads tab names, the start of a word in them and a few other words', () => {
    expect(settingsTabFor('')).toBeNull();
    expect(settingsTabFor('AI')).toBe('ai');
    expect(settingsTabFor('brief')).toBe('brief');
    expect(settingsTabFor('daily')).toBe('brief');
    expect(settingsTabFor('sync')).toBe('hub');
    expect(settingsTabFor('lock')).toBe('privacy');
    expect(settingsTabFor('data')).toBe('data');
    expect(settingsTabFor('xyz')).toBe('unknown');
  });

  it('takes a tab name as shown, in any case', () => {
    expect(settingsTabFor('Hub & sync')).toBe('hub');
    expect(settingsTabFor('hub sync')).toBe('hub');
    expect(settingsTabFor('Daily brief')).toBe('brief');
    expect(settingsTabFor('YOUR DATA')).toBe('data');
    expect(settingsTabFor('cap box')).toBe('capture');
    expect(settingsTabFor('daily data')).toBe('unknown');
  });
});

describe('/lock and /unlock', () => {
  it('locks and unlocks', async () => {
    expect((await run('/unlock')).message).toBe('Avchetan is already unlocked');
    expect((await run('/lock')).message).toBe('Locked');
    expect(deps.lock.lockNow).toHaveBeenCalled();
    expect((await run('/unlock')).message).toBe('Unlocked');
    expect(deps.lock.unlock).toHaveBeenCalled();
  });

  it('says how to turn the lock on when it is off', async () => {
    lockStatus = { configured: true, enabled: false, locked: false };
    expect((await run('/lock')).message).toBe(
      'The app lock is off. Turn it on with /settings privacy',
    );
    expect(deps.lock.lockNow).not.toHaveBeenCalled();
    expect((await run('/unlock')).message).toMatch(/app lock is off/);
  });
});

describe('/brief and /sync', () => {
  it('makes today’s brief and opens Days', async () => {
    expect((await run('/brief')).message).toBe('Today’s brief is ready');
    expect(deps.makeBrief).toHaveBeenCalledWith('2026-11-07');
    expect(deps.openDays).toHaveBeenCalled();
  });

  it('syncs and says how it went', async () => {
    expect((await run('/sync')).message).toBe('Synced');
    deps.syncNow = vi.fn(async () => 'not_configured' as const);
    expect((await run('/sync')).message).toContain('isn’t connected');
  });
});

describe('text that is no command', () => {
  it('is left for the AI to read', async () => {
    expect(await plan('/finish the plumber thing')).toEqual({
      kind: 'ask_ai',
      input: 'finish the plumber thing',
    });
  });

  it('opens a page when its words name one', async () => {
    await run('/setting appearance');
    expect(deps.openSettings).toHaveBeenCalledWith('appearance');
  });
});

describe('/open and the short commands on the PC', () => {
  it('opens a page, a Settings tab, or Search with the words', async () => {
    await run('/open trnds');
    expect(deps.openPage).toHaveBeenCalledWith('trends');
    await run('/open settings hub');
    expect(deps.openSettings).toHaveBeenCalledWith('hub');
    await run('/open lock');
    expect(deps.openSettings).toHaveBeenCalledWith('privacy');
    await run('/days');
    expect(deps.openPage).toHaveBeenCalledWith('timeline');
    await run('/search plumber');
    expect(deps.openSearch).toHaveBeenCalledWith('plumber');
  });
});

describe('/teach', () => {
  it('sends the whole wish to Settings, and opens it with none', async () => {
    expect(await plan('/teach when I type gym, log it')).toMatchObject({
      label: expect.stringMatching(/before it is saved/),
    });
    await run('/teach when I type gym, log it');
    expect(deps.openTeach).toHaveBeenCalledWith('when I type gym, log it');
    await run('/teach');
    expect(deps.openTeach).toHaveBeenLastCalledWith('');
    expect(await plan(`/teach ${'a'.repeat(501)}`)).toMatchObject({ kind: 'error' });
  });
});

describe('/plan', () => {
  it('sends all the words to Plan my day, and opens it with none', async () => {
    await run('/plan free 10 to 6: report 2h, gym');
    expect(deps.openPlan).toHaveBeenCalledWith('free 10 to 6: report 2h, gym');
    await run('/plan');
    expect(deps.openPlan).toHaveBeenLastCalledWith('');
    expect(await plan(`/plan ${'a'.repeat(501)}`)).toMatchObject({ kind: 'error' });
  });
});

describe('commands the user taught', () => {
  const teach = (name: string, steps: unknown[]) =>
    store.write((tx) =>
      store.repos.recipes.save(tx, { kind: 'command', name, body: { steps } } as never),
    );
  async function planTaughtText(text: string) {
    const parsed = parseCommand(text);
    if (!parsed) throw new Error('not a command');
    return planCommand(deps, parsed, await open(), await store.repos.recipes.list(store.db));
  }

  it('runs one with the PC’s own pages and app lock', async () => {
    await teach('away', [{ do: 'log', text: 'Stepped out' }, { do: 'lock' }]);
    const planned = await planTaughtText('/away');
    if (planned.kind !== 'run') throw new Error('expected a run plan');
    expect((await planned.run()).message).toBe('Logged “Stepped out” · Locked');
    expect(deps.lock.lockNow).toHaveBeenCalled();
    expect(deps.captured).toHaveBeenCalled();

    await teach('hub', [{ do: 'open', page: 'settings hub' }]);
    const opens = await planTaughtText('/hub');
    if (opens.kind === 'run') await opens.run();
    expect(deps.openSettings).toHaveBeenCalledWith('hub');
  });

  it('leaves other words to the AI', async () => {
    expect(await planTaughtText('/zzz now')).toMatchObject({ kind: 'ask_ai' });
  });
});

describe('the open step’s pages', () => {
  it('opens exactly the page picked in the form, by its ID', () => {
    for (const { id, name } of PC_PLACES) {
      const planned = planOpen({ platform: 'pc', places: PC_PLACES, open: vi.fn() }, id);
      expect(planned).toMatchObject({ kind: 'run', label: `Open ${name}` });
    }
  });
});
