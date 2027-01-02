import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays, configureLogging, type LocalDate } from '@avchetan/shared';
import { createMemoryLogSink } from '@avchetan/shared/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runWrite } from '../writes/actions';
import { clearUsageCounts, createUsageCounter, setUsageCounting, USAGE_KEPT_DAYS } from './counter';
import { usageCommands, usagePages, usedCommand } from './names';
import { whatYouUse } from './what-you-use';

const DAY = '2026-10-26' as LocalDate;

let store: ClientStore;
let day: LocalDate;
let nowMs: number;
beforeEach(async () => {
  ({ store } = await openTestStore({ start: `${DAY}T10:00:00.000Z` }));
  day = DAY;
  nowMs = 0;
});
afterEach(() => vi.unstubAllGlobals());

const counter = () => createUsageCounter({ store, today: () => day, nowMs: () => nowMs });
const totals = async () => Object.fromEntries(await store.usage.usageSince(store.db, '2000-01-01'));
const report = async (platform: 'pc' | 'phone' = 'pc') => {
  const sections = await whatYouUse({ store, today: day, timeZone: 'UTC', platform });
  return Object.fromEntries(sections.map((section) => [section.title, section]));
};
/** Counting isn't awaited by the apps, so the tests wait for the totals. */
const settled = (expected: Record<string, number>) =>
  vi.waitFor(async () => expect(await totals()).toEqual(expected));

describe('the usage counter', () => {
  it('adds up pages and commands', async () => {
    const uses = counter();
    uses.page('tasks');
    uses.page('today');
    uses.page('tasks');
    uses.command('done');
    uses.command('done');
    await settled({ 'page:tasks': 2, 'page:today': 1, 'command:done': 2 });
  });

  it('counts the same page again only after a minute', async () => {
    const uses = counter();
    uses.page('today');
    nowMs = 59_000;
    uses.page('today');
    nowMs = 60_000;
    uses.page('today');
    await settled({ 'page:today': 2 });
  });

  it('counts nothing while it is off, and keeps what it had', async () => {
    const uses = counter();
    uses.command('undo');
    await settled({ 'command:undo': 1 });
    await setUsageCounting(store, false);
    uses.command('undo');
    uses.page('tags');
    await setUsageCounting(store, true);
    uses.command('sync');
    await settled({ 'command:undo': 1, 'command:sync': 1 });
  });

  it('keeps 90 days, today included', async () => {
    const uses = counter();
    uses.command('find');
    await settled({ 'command:find': 1 });
    day = addDays(DAY, USAGE_KEPT_DAYS - 1);
    uses.command('brief');
    await settled({ 'command:find': 1, 'command:brief': 1 });
    day = addDays(DAY, USAGE_KEPT_DAYS);
    uses.command('brief');
    await settled({ 'command:brief': 2 });
  });

  it('asks no network, adds nothing to the outbox, the export or the log', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { sink, records } = createMemoryLogSink();
    configureLogging({ sink, level: 'debug' });
    const waiting = (await store.sync.listOutbox()).length;
    const uses = counter();
    uses.page('people');
    uses.command('taught');
    await settled({ 'page:people': 1, 'command:taught': 1 });
    await report();
    await clearUsageCounts(store);
    expect(await totals()).toEqual({});
    await store.sync.enqueueEverything();
    const tables = (await store.sync.listOutbox()).map((entry) => entry.tableName);
    expect(tables).toHaveLength(waiting);
    expect(tables).not.toContain('usage_counts');
    expect(Object.keys((await store.exportData()).tables)).not.toContain('usage_counts');
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.stringify(records)).not.toMatch(/page:|command:|people|taught/);
  });
});

describe('what a typed command counts as', () => {
  const parsed = { command: null, word: 'x', text: '', input: 'x' };
  it('never holds a taught name or typed words', () => {
    expect(usedCommand({ ...parsed, word: 'leaving' } as never, true)).toBe('taught');
    expect(usedCommand({ ...parsed, command: 'done' } as never, false)).toBe('done');
    expect(usedCommand({ ...parsed, input: 'setting theme' } as never, false)).toBe('open');
  });
});

describe('What you use', () => {
  const write = { today: () => DAY, textSource: 'desktop_text' } as const;
  const capture = (source: 'desktop_text' | 'desktop_voice' | 'mobile_text') =>
    store.write((tx) =>
      store.repos.rawLogs.capture(tx, { content: 'Made up', source, capturedTz: 'UTC' }),
    );

  it('counts this device’s own rows', async () => {
    await capture('desktop_text');
    await capture('desktop_text');
    await capture('desktop_voice');
    const deleted = await capture('desktop_voice');
    await store.write((tx) => store.repos.rawLogs.softDelete(tx, deleted.id));
    await store.recordAsk({ question: 'How far did I walk?', answer: '2 km', citedIds: [] });
    await runWrite({ store, ...write }, 'plan.save', {
      days: [{ planDate: DAY, freeHours: [{ from: 540, to: 720 }], items: [] }],
    });
    const routine = await runWrite({ store, ...write }, 'routine.create', {
      title: 'Water the plants',
      kind: 'confirm',
      repeatRule: { freq: 'daily', start: DAY },
      windowStart: null,
      windowEnd: null,
      today: DAY,
    });
    await runWrite({ store, ...write }, 'routineDay.setDone', {
      routineId: routine.id,
      day: DAY,
      done: true,
    });
    const shown = await report();
    expect(shown.Entries?.rows).toEqual([
      { label: 'Typed', count: 2 },
      { label: 'By voice', count: 1 },
    ]);
    expect(shown['Planning and asking']?.rows).toEqual([
      { label: 'Days planned', count: 1 },
      { label: 'Routines ticked', count: 1 },
      { label: 'Questions asked', count: 1 },
    ]);
  });

  it('leaves out another device’s entries and what is older than 30 days', async () => {
    await capture('desktop_text');
    const other = await openTestStore({ deviceId: 'other-device' });
    const row = await other.store.write((tx) =>
      other.store.repos.rawLogs.capture(tx, {
        content: 'Made up',
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    await store.sync.applyRemote([{ table: 'raw_logs', row } as never]);
    expect((await report()).Entries?.rows[0]?.count).toBe(1);
    day = addDays(DAY, 29);
    expect((await report()).Entries?.rows[0]?.count).toBe(1);
    day = addDays(DAY, 30);
    expect((await report()).Entries?.rows[0]?.count).toBe(0);
  });

  it('lists the used pages and commands first, and names the rest', async () => {
    const uses = counter();
    uses.page('tags');
    uses.page('tasks');
    uses.page('tags');
    uses.command('taught');
    await settled({ 'page:tags': 2, 'page:tasks': 1, 'command:taught': 1 });
    const shown = await report('phone');
    expect(shown['Pages opened']?.rows).toEqual([
      { label: 'Tags', count: 2 },
      { label: 'Tasks', count: 1 },
    ]);
    expect(shown['Pages opened']?.unused).toContain('Ask');
    expect(shown['Pages opened']?.unused).not.toContain('Categories');
    expect(shown['Commands used']?.rows).toEqual([{ label: 'Your own commands', count: 1 }]);
    expect(shown['Commands used']?.unused).toContain('/done');
  });

  it('has each name once', () => {
    const names = [...usagePages('pc'), ...usageCommands()].map(({ name }) => name);
    expect(new Set(names).size).toBe(names.length);
  });
});
