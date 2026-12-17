import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { LocalDate } from '@avchetan/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  gatherEntries,
  gatherLookups,
  MAX_GATHERED,
  MAX_GATHERED_CHARS,
  searchWordsOf,
} from './gather';
import { periodOf } from './question-facts';
import { createAnalysisTools, createCitations } from './tools';

const TODAY = '2026-10-30' as LocalDate;
let store: ClientStore;

beforeEach(async () => {
  ({ store } = await openTestStore({ start: '2026-10-30T10:00:00.000Z' }));
});

async function entry(text: string, at: string, options: { private?: boolean; day?: string } = {}) {
  const log = await store.write((tx) =>
    store.repos.rawLogs.capture(tx, {
      content: text,
      source: 'desktop_text',
      capturedTz: 'UTC',
      capturedAt: at,
      ...(options.private ? { privacy: 'local_only' as const } : {}),
    }),
  );
  if (options.day) {
    await store.write((tx) =>
      store.repos.activities.create(tx, {
        categoryId: seedCategoryId('health'),
        title: text,
        loggedDate: options.day as string,
        rawLogId: log.id,
      }),
    );
  }
  return log;
}

const gather = (question: string, extra: Partial<Parameters<typeof gatherEntries>[1]> = {}) =>
  gatherEntries(store, {
    question,
    period: periodOf(question, TODAY),
    today: TODAY,
    timeZone: 'UTC',
    scope: { includePrivate: false },
    citations: createCitations(),
    ...extra,
  });

describe('searchWordsOf', () => {
  it('keeps the words that say what to look for', () => {
    expect(searchWordsOf('When did my knee hurt last week?')).toEqual(['knee', 'hurt']);
    expect(searchWordsOf('What did I promise Ravi?')).toEqual(['promise', 'ravi']);
    expect(searchWordsOf('how many workouts this week')).toEqual(['workout']);
    expect(searchWordsOf('Why was I tired on Monday?')).toEqual(['tired', 'monday']);
  });

  it('keeps at most four', () => {
    expect(searchWordsOf('knee ankle elbow wrist shoulder')).toHaveLength(4);
  });
});

describe('gatherEntries (v0.7.0 Day 3)', () => {
  it('finds entries by the question’s words, then today and yesterday, once each', async () => {
    await entry('knee hurt after the run', '2026-10-12T08:00:00.000Z');
    await entry('coffee with a friend', '2026-10-30T08:00:00.000Z');
    await entry('knee felt better', '2026-10-29T08:00:00.000Z');
    await entry('bought bread', '2026-10-20T08:00:00.000Z');

    const { entries, searchedFor } = await gather('when did my knee hurt?');

    expect(searchedFor).toEqual(['knee', 'hurt']);
    expect(entries.map((e) => e.text)).toEqual([
      'knee felt better',
      'knee hurt after the run',
      'coffee with a friend',
    ]);
    expect(entries.map((e) => e.ref)).toEqual([1, 2, 3]);
    expect(entries[1]).toMatchObject({ saved: '2026-10-12 08:00' });
  });

  it('gathers a short period’s days, including entries about a day written later', async () => {
    await entry('slept badly', '2026-10-27T07:00:00.000Z');
    await entry('long walk', '2026-10-28T09:00:00.000Z', { day: '2026-10-26' });
    await entry('the week before', '2026-10-21T09:00:00.000Z');

    const { entries } = await gather('what happened this week?');

    expect(entries.map((e) => e.text)).toEqual(['long walk', 'slept badly']);
  });

  it('leaves a long period to search and the totals', async () => {
    await entry('slept badly', '2026-10-12T07:00:00.000Z');

    const { entries } = await gather('what happened this month?');

    expect(entries).toEqual([]);
  });

  it('keeps private entries out unless the scope lets them in', async () => {
    await entry('a private note', '2026-10-30T07:00:00.000Z', { private: true });

    expect((await gather('what did I do today?')).entries).toEqual([]);
    expect(
      (await gather('what did I do today?', { scope: { includePrivate: true } })).entries,
    ).toHaveLength(1);
  });

  it('puts matches by meaning first, read here so privacy still applies', async () => {
    const stiff = await entry('stiff leg on the stairs', '2026-10-01T07:00:00.000Z');
    const secret = await entry('private ache', '2026-10-02T07:00:00.000Z', { private: true });
    const searchHistory = vi.fn(async () => [{ rawLogId: secret.id }, { rawLogId: stiff.id }]);

    const { entries } = await gather('when did my knee hurt?', { searchHistory });

    expect(searchHistory).toHaveBeenCalledWith({ query: 'when did my knee hurt?' });
    expect(entries.map((e) => e.text)).toEqual(['stiff leg on the stairs']);
  });

  it('stays within its budget of entries and characters', async () => {
    for (let i = 0; i < MAX_GATHERED + 5; i++) {
      await entry(
        `note ${i} ${'x'.repeat(300)}`,
        `2026-10-30T09:${String(10 + i).padStart(2, '0')}:00.000Z`,
      );
    }

    const { entries } = await gather('what did I do today?');

    const chars = entries.reduce((sum, e) => sum + e.text.length, 0);
    expect(entries.length).toBeLessThanOrEqual(MAX_GATHERED);
    expect(chars).toBeLessThanOrEqual(MAX_GATHERED_CHARS);
    expect(entries.length).toBeGreaterThan(10);
  });
});

describe('gatherLookups (v0.7.0 Day 3)', () => {
  const lookupsFor = (question: string) =>
    gatherLookups(store, {
      question,
      today: TODAY,
      scope: { includePrivate: false },
      tools: createAnalysisTools(store, {
        scope: { includePrivate: false },
        today: TODAY,
        citations: createCitations(),
      }),
    });

  async function promise(title: string, person: string) {
    const log = await entry(title, '2026-10-20T08:00:00.000Z');
    await store.write(async (tx) => {
      const task = await store.repos.tasks.create(tx, { title, rawLogId: log.id, dueDate: null });
      const entity = await store.repos.entities.ensure(tx, { kind: 'person', name: person });
      await store.repos.entities.mention(tx, {
        entityId: entity.id,
        targetType: 'task',
        targetId: task.id,
        role: 'owed_to',
      });
    });
  }

  it('looks up open tasks, or overdue ones, for a question about tasks', async () => {
    await store.write((tx) => store.repos.tasks.create(tx, { title: 'Fix the tap' }));

    const open = await lookupsFor('Which chores are still open?');
    const overdue = await lookupsFor('what tasks are overdue?');

    expect(open).toMatchObject([
      { toolName: 'query_tasks', input: { status: 'open' }, output: { totalFound: 1 } },
    ]);
    expect(overdue).toMatchObject([{ toolName: 'query_tasks', input: { status: 'overdue' } }]);
  });

  it('looks up the person a question names, and their promises', async () => {
    await promise('Send Ravi the photos', 'Ravi Kumar');

    const lookups = await lookupsFor('What did I promise Ravi?');

    expect(lookups.map((lookup) => lookup.toolName)).toEqual([
      'query_entities',
      'query_commitments',
    ]);
    expect(lookups[1]).toMatchObject({ input: { person: 'ravi' }, output: { totalFound: 1 } });
  });

  it('takes a word for a name only when a name, or a word of it, starts with it', async () => {
    await promise('Return the book', 'Meera');

    // The search finds "era" inside Meera; that is not naming her.
    expect(await lookupsFor('What happened in that era?')).toEqual([]);
    expect(await lookupsFor('When did I see Meera?')).toMatchObject([
      { toolName: 'query_entities' },
    ]);
  });

  it('looks nothing up for other questions', async () => {
    expect(await lookupsFor('Why was I tired on Monday?')).toEqual([]);
  });
});
