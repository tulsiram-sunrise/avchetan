import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCaptureInput } from '../capture';
import {
  createAnalysisTools,
  createCitations,
  normalizeCitations,
  type SearchHistory,
  savedAt,
} from './tools';

let store: ClientStore;

beforeEach(async () => {
  ({ store } = await openTestStore());
});

const today = '2026-10-30';
const toolsFor = (includePrivate: boolean) =>
  createAnalysisTools(store, {
    scope: { includePrivate },
    today,
    citations: createCitations(),
  });

const run = async (tool: { execute?: unknown } | undefined, input: unknown) => {
  if (!tool) throw new Error('tool not offered');
  // biome-ignore lint/suspicious/noExplicitAny: the SDK's execute options aren't used by these tools
  return (tool.execute as any)(input, {});
};

async function logWith(
  text: string,
  item: { category?: 'workout' | 'diet'; title: string; date: string; metrics?: object },
) {
  const log = await store.write((tx) =>
    store.repos.rawLogs.capture(
      tx,
      buildCaptureInput(text, { source: 'desktop_text', capturedTz: 'UTC' }),
    ),
  );
  await store.write((tx) =>
    store.repos.activities.create(tx, {
      categoryId: seedCategoryId(item.category ?? 'workout'),
      title: item.title,
      loggedDate: item.date,
      metrics: (item.metrics ?? {}) as Record<string, unknown>,
      rawLogId: log.id,
    }),
  );
  return log;
}

describe('analysis tools', () => {
  it('counts workouts in a date range', async () => {
    await logWith('run', { title: 'Run', date: '2026-10-27' });
    await logWith('gym', { title: 'Gym', date: '2026-10-29' });
    await logWith('old', { title: 'Old', date: '2026-10-01' });
    await logWith('food', { category: 'diet', title: 'Lunch', date: '2026-10-28' });

    const result = await run(toolsFor(false).aggregate_metrics, {
      category: 'workout',
      from: '2026-10-26',
      to: today,
      agg: 'count',
    });

    expect(result).toMatchObject({ result: 2, sourceRefs: [1, 2] });
  });

  it('adds up a metric and ignores rows without it', async () => {
    await logWith('run', { title: 'Run', date: '2026-10-27', metrics: { distance_km: 5 } });
    await logWith('run', { title: 'Run', date: '2026-10-28', metrics: { distance_km: 7.5 } });
    await logWith('gym', { title: 'Gym', date: '2026-10-29' });

    const result = await run(toolsFor(false).aggregate_metrics, {
      metric: 'distance_km',
      agg: 'sum',
    });

    expect(result).toMatchObject({ result: 12.5, rows: 2, sourceRefs: [1, 2] });
  });

  it('filters by a tag on the entry, including nested tags', async () => {
    await logWith('ran #health/knee', { title: 'Run', date: '2026-10-27' });
    await logWith('ran again', { title: 'Run 2', date: '2026-10-28' });

    const result = await run(toolsFor(false).query_activities, { tag: 'health' });

    expect(result.activities.map((a: { title: string }) => a.title)).toEqual(['Run']);
  });

  it('finds overdue tasks', async () => {
    await store.write(async (tx) => {
      await store.repos.tasks.create(tx, { title: 'Late', dueDate: '2026-10-29' });
      await store.repos.tasks.create(tx, { title: 'Later', dueDate: '2026-11-01' });
      await store.repos.tasks.create(tx, { title: 'Undated' });
    });

    const result = await run(toolsFor(false).query_tasks, { status: 'overdue' });

    expect(result.tasks.map((t: { title: string }) => t.title)).toEqual(['Late']);
    // Said as "overdue", not "open": a model read "open" as not overdue (v0.7.0 Day 4).
    expect(result.tasks[0].status).toBe('overdue');
    // Added by hand, from no entry: no ref, so the model has nothing to cite for it.
    expect(result.tasks[0]).not.toHaveProperty('ref');
    const open = await run(toolsFor(false).query_tasks, { status: 'open' });
    expect(open.tasks.map((t: { title: string; status: string }) => [t.title, t.status])).toEqual(
      expect.arrayContaining([
        ['Late', 'overdue'],
        ['Later', 'open'],
        ['Undated', 'open'],
      ]),
    );
  });

  it('tells done, partly done and cancelled tasks apart, and keeps cancelled ones out of overdue', async () => {
    await store.write(async (tx) => {
      const r = store.repos.tasks;
      const done = await r.create(tx, { title: 'Paid rent', dueDate: '2026-10-25' });
      await r.complete(tx, done.id, '2026-10-25', 'paid online');
      const dropped = await r.create(tx, { title: 'Old plan', dueDate: '2026-10-25' });
      await r.cancel(tx, dropped.id, '2026-10-25');
      const half = await r.create(tx, { title: 'Report', dueDate: '2026-10-25' });
      await r.partlyDone(tx, half.id, 50);
    });
    const tools = toolsFor(false);

    const overdue = await run(tools.query_tasks, { status: 'overdue' });
    const done = await run(tools.query_tasks, { status: 'done' });
    const cancelled = await run(tools.query_tasks, { status: 'cancelled' });

    expect(overdue.tasks).toMatchObject([
      { title: 'Report', status: 'overdue', partlyDonePct: 50 },
    ]);
    expect(done.tasks).toMatchObject([{ title: 'Paid rent', doneNote: 'paid online' }]);
    expect(cancelled.tasks).toMatchObject([{ title: 'Old plan', status: 'cancelled' }]);
  });

  it('gives each entry one number, and clips long text', async () => {
    const long = 'x'.repeat(900);
    await logWith(long, { title: 'Run', date: '2026-10-27' });
    const tools = toolsFor(false);

    const first = await run(tools.query_activities, {});
    const again = await run(tools.query_activities, {});
    const [log] = await run(tools.get_logs, { refs: [first.activities[0].ref] });

    expect(again.activities[0].ref).toBe(first.activities[0].ref);
    expect(log.text).toHaveLength(500);
  });

  it('searches the original text, ignoring case', async () => {
    await logWith('ran 7k, Knee hurt near the end', { title: 'Evening run', date: '2026-10-27' });
    await logWith('ran 3k', { title: 'Short run', date: '2026-10-28' });

    const found = await run(toolsFor(false).search_entries, { text: 'knee' });

    expect(found).toMatchObject([{ ref: 1, text: 'ran 7k, Knee hurt near the end' }]);
  });

  it('applies the dates before the row limit', async () => {
    // Typed first, so the oldest; about a day in March 2025.
    await logWith('knee hurt on the stairs', { title: 'Knee pain', date: '2025-03-05' });
    for (let i = 0; i < 35; i++) {
      await logWith(`knee better, day ${i}`, { title: 'Walk', date: '2026-10-28' });
    }

    const found = await run(toolsFor(false).search_entries, {
      text: 'knee',
      from: '2025-03-01',
      to: '2025-03-31',
    });

    expect(found).toMatchObject([{ date: '2025-03-05', text: 'knee hurt on the stairs' }]);
  });

  it('dates a found entry by when it happened, not when it was typed', async () => {
    await logWith('yesterday my knee hurt', { title: 'Knee pain', date: '2026-10-20' });

    const [found] = await run(toolsFor(false).search_entries, { text: 'knee' });

    expect(found.date).toBe('2026-10-20');
  });

  it('says when each entry was saved, in local time, for the model to judge', async () => {
    const log = await logWith('now going to sleep', {
      title: 'Going to sleep',
      date: '2026-10-29',
    });
    // Test entries are saved in UTC, so local time is the instant's own.
    const saved = `${log.capturedAt.slice(0, 10)} ${log.capturedAt.slice(11, 16)}`;
    const tools = toolsFor(false);

    const { activities } = await run(tools.query_activities, {});
    const found = await run(tools.search_entries, { text: 'sleep' });
    const [read] = await run(tools.get_logs, { refs: [found[0].ref] });

    expect(activities).toMatchObject([{ title: 'Going to sleep', date: '2026-10-29', saved }]);
    expect(found).toMatchObject([{ date: '2026-10-29', saved }]);
    expect(read.saved).toBe(saved);
  });

  it('gives the saved time where the entry was written', () => {
    expect(savedAt({ capturedAt: '2026-11-14T19:02:00.000Z', capturedTz: 'Asia/Kolkata' })).toBe(
      '2026-11-15 00:32',
    );
  });

  it('removes citations nobody handed out', () => {
    const citations = createCitations();
    citations.numberOf('log-1');

    expect(citations.withoutInvented('Ran 12 km [12]. Fine [1].')).toBe('Ran 12 km. Fine [1].');
  });

  it('keeps private entries out of a text search', async () => {
    await logWith('knee hurt !private', { title: 'Hidden', date: '2026-10-27' });

    expect(await run(toolsFor(false).search_entries, { text: 'knee' })).toEqual([]);
    expect(await run(toolsFor(true).search_entries, { text: 'knee' })).toHaveLength(1);
  });

  it.each([
    ['done【3】', 'done[3]'],
    ['done [1, 2]', 'done [1] [2]'],
    ['done【1，2】', 'done[1] [2]'],
    ['done [4]', 'done [4]'],
    ['arrays like [a] stay', 'arrays like [a] stay'],
    ['You did **3 workouts**', 'You did 3 workouts'],
  ])('normalizes citations in %s', (text, expected) => {
    expect(normalizeCitations(text)).toBe(expected);
  });

  it('ignores refs nobody handed out', async () => {
    expect(await run(toolsFor(false).get_logs, { refs: [99] })).toEqual([]);
  });

  describe('private entries', () => {
    beforeEach(async () => {
      await logWith('a secret #therapy !private', { title: 'Therapy session', date: '2026-10-29' });
      await logWith('a normal day #running', { title: 'Run', date: '2026-10-29' });
    });

    it('stay out of every result a cloud model can read', async () => {
      const tools = toolsFor(false);

      const everything = JSON.stringify([
        await run(tools.query_activities, {}),
        await run(tools.aggregate_metrics, { agg: 'count' }),
        await run(tools.list_tags, {}),
        await run(tools.streaks, {}),
        await run(tools.query_tasks, { status: 'open' }),
      ]);

      expect(everything).not.toMatch(/therapy/i);
      expect(await run(tools.aggregate_metrics, { agg: 'count' })).toMatchObject({ result: 1 });
    });

    it('can’t be reached by guessing a ref', async () => {
      const citations = createCitations();
      const [secret] = await store.queries.logsWithStatus(store.db, ['pending_llm']);
      const logs = await store.queries.recentRawLogs(store.db, { limit: 5 });
      const hidden = logs.find((log) => log.privacy !== 'normal') ?? secret;
      const ref = citations.numberOf(hidden?.id as string);
      const tools = createAnalysisTools(store, {
        scope: { includePrivate: false },
        today,
        citations,
      });

      expect(await run(tools.get_logs, { refs: [ref] })).toEqual([]);
    });

    it('are visible to a model on this PC', async () => {
      const result = await run(toolsFor(true).aggregate_metrics, { agg: 'count' });

      expect(result).toMatchObject({ result: 2 });
    });
  });
});

describe('search_history', () => {
  const withSearch = (includePrivate: boolean, searchHistory: SearchHistory) =>
    createAnalysisTools(store, {
      scope: { includePrivate },
      today,
      citations: createCitations(),
      searchHistory,
    });

  it('is offered only when the device knows a hub', () => {
    expect(toolsFor(false)).not.toHaveProperty('search_history');
    expect(withSearch(false, async () => [])).toHaveProperty('search_history');
  });

  it('keeps the hub’s order, and dates entries by when they happened', async () => {
    const run1 = await logWith('stiff leg after the run', { title: 'Run', date: '2026-10-28' });
    const physio = await logWith('physio session', { title: 'Physio', date: '2026-10-29' });
    const tools = withSearch(false, async () => [{ rawLogId: physio.id }, { rawLogId: run1.id }]);

    const result = await run(tools.search_history, { query: 'knee pain' });

    expect(result).toMatchObject([
      { ref: 1, date: '2026-10-29', text: 'physio session' },
      { ref: 2, date: '2026-10-28', text: 'stiff leg after the run' },
    ]);
  });

  it('asks the hub for entries saved around the dates', async () => {
    const asked: Parameters<SearchHistory>[0][] = [];
    const tools = withSearch(false, async (input) => {
      asked.push(input);
      return [];
    });

    await run(tools.search_history, { query: 'knee', from: '2026-03-01', to: '2026-03-31' });
    await run(tools.search_history, { query: 'knee' });

    // Any zone's March 1st, to a week after any zone's March 31st.
    expect(asked).toEqual([
      { query: 'knee', from: '2026-02-28T10:00:00.000Z', to: '2026-04-08T12:00:00.000Z' },
      { query: 'knee' },
    ]);
  });

  it('says so when the hub can’t be reached', async () => {
    const tools = withSearch(false, async () => null);

    expect(await run(tools.search_history, { query: 'knee' })).toEqual({ unavailable: true });
  });

  it('keeps private entries from a cloud model, whatever the hub returns', async () => {
    const hidden = await logWith('!private knee hurts', { title: 'Note', date: '2026-10-29' });
    const tools = withSearch(false, async () => [{ rawLogId: hidden.id }]);

    expect(await run(tools.search_history, { query: 'knee' })).toEqual([]);
  });
});

describe('people and promises', () => {
  async function promiseLog(
    text: string,
    title: string,
    person: string,
    role: 'owed_to' | 'owed_by',
    dueDate: string | null,
  ) {
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(
        tx,
        buildCaptureInput(text, { source: 'desktop_text', capturedTz: 'UTC' }),
      ),
    );
    await store.write(async (tx) => {
      const task = await store.repos.tasks.create(tx, { title, rawLogId: log.id, dueDate });
      const entity = await store.repos.entities.ensure(tx, { kind: 'person', name: person });
      await store.repos.entities.mention(tx, {
        entityId: entity.id,
        targetType: 'task',
        targetId: task.id,
        role,
      });
      await store.repos.entities.mention(tx, {
        entityId: entity.id,
        targetType: 'raw_log',
        targetId: log.id,
        role: 'with',
      });
    });
    return log;
  }

  beforeEach(async () => {
    await promiseLog(
      'Promised Rahul the schema by Wednesday',
      'Send Rahul the schema',
      'Rahul',
      'owed_to',
      '2026-10-28',
    );
    await promiseLog(
      'Rahul Sharma will send the invoice',
      'Get the invoice from Rahul',
      'Rahul Sharma',
      'owed_by',
      null,
    );
    await promiseLog('Call mom back about the migration', 'Call mom back', 'Mom', 'owed_to', null);
  });

  it('answers what I owe someone, matching part of a name', async () => {
    const result = await run(toolsFor(false).query_commitments, {
      person: 'rahul',
      direction: 'i_owe',
    });
    expect(result).toMatchObject({
      totalFound: 1,
      promises: [
        {
          ref: 1,
          title: 'Send Rahul the schema',
          person: 'Rahul',
          direction: 'i_owe',
          dueDate: '2026-10-28',
          status: 'overdue',
        },
      ],
    });
    const overdue = await run(toolsFor(false).query_commitments, { status: 'overdue' });
    expect(overdue.promises.map((p: { title: string }) => p.title)).toEqual([
      'Send Rahul the schema',
    ]);
    const both = await run(toolsFor(false).query_commitments, { person: 'rahul' });
    expect(both.totalFound).toBe(2);
  });

  it('says so for someone it doesn’t know', async () => {
    expect(await run(toolsFor(false).query_commitments, { person: 'Zed' })).toMatchObject({
      totalFound: 0,
      unknownPerson: 'Zed',
    });
  });

  it('finds people by name and by topic, with last seen', async () => {
    const [mom] = await run(toolsFor(false).query_entities, { topic: 'migration' });
    expect(mom).toMatchObject({
      name: 'Mom',
      kind: 'person',
      entries: 1,
      openPromisesYouOwe: 1,
      recentRefs: [1],
    });
    expect(mom.lastSeen).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const rahuls = await run(toolsFor(false).query_entities, { name: 'rahul' });
    expect(rahuls.map((r: { name: string }) => r.name).sort()).toEqual(['Rahul', 'Rahul Sharma']);
  });
});
