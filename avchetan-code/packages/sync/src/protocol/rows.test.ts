import { SYNCED_TABLE_NAMES } from '@avchetan/db';
import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { isSyncedTable, SYNCED_ROW_SCHEMAS } from './rows';

async function capturedRow() {
  const { store } = await openTestStore();
  return store.write((tx) =>
    store.repos.rawLogs.capture(tx, {
      content: 'an entry',
      source: 'desktop_text',
      capturedTz: 'UTC',
    }),
  );
}

describe('synced row schemas', () => {
  it('has one for every synced table, and for nothing else', () => {
    expect(Object.keys(SYNCED_ROW_SCHEMAS).sort()).toEqual([...SYNCED_TABLE_NAMES].sort());
    expect(isSyncedTable('settings')).toBe(false);
    expect(isSyncedTable('toString')).toBe(false);
  });

  it('accepts a real client row unchanged', async () => {
    const row = await capturedRow();

    expect(SYNCED_ROW_SCHEMAS.raw_logs?.parse(row)).toEqual(row);
  });

  it('rejects a timestamp that is not the fixed format', async () => {
    const row = { ...(await capturedRow()), updatedAt: '2026-10-26 10:00:00' };

    expect(SYNCED_ROW_SCHEMAS.raw_logs?.safeParse(row).success).toBe(false);
  });

  it('passes on an enum value from a newer app unchanged (ADR-0032)', async () => {
    const row = { ...(await capturedRow()), source: 'mobile_clipboard', status: 'waiting_for_hub' };

    expect(SYNCED_ROW_SCHEMAS.raw_logs?.parse(row)).toEqual(row);
  });

  it('still rejects an enum value no app would write', async () => {
    const row = await capturedRow();

    for (const status of ['', 'Processed', 'pending llm', 'x'.repeat(65), 7, null]) {
      expect(
        SYNCED_ROW_SCHEMAS.raw_logs?.safeParse({ ...row, status }).success,
        String(status),
      ).toBe(false);
    }
  });

  it('drops fields it does not know', async () => {
    const row = await capturedRow();

    const parsed = SYNCED_ROW_SCHEMAS.raw_logs?.parse({ ...row, fromTheFuture: 1 });

    expect(parsed).toEqual(row);
  });

  it('reads a nullable field an older client does not send as null', async () => {
    const { exampleForgottenAt: _missing, ...fromAnOlderApp } = await capturedRow();

    const parsed = SYNCED_ROW_SCHEMAS.raw_logs?.parse(fromAnOlderApp);

    expect(parsed).toMatchObject({ exampleForgottenAt: null });
  });

  it('reads a tag row from an app without private tags as not private', async () => {
    const { store } = await openTestStore();
    const tag = await store.write((tx) => store.repos.tags.ensurePath(tx, 'health'));
    const { makesPrivate: _missing, ...fromAnOlderApp } = tag;

    expect(SYNCED_ROW_SCHEMAS.tags?.parse(fromAnOlderApp)).toMatchObject({ makesPrivate: false });
  });

  it('reads a task row from an app before v0.5.0 as open, with no note or progress', async () => {
    const { store } = await openTestStore();
    const task = await store.write((tx) => store.repos.tasks.create(tx, { title: 'Pay rent' }));
    const { completionNote: _n, progressPct: _p, cancelledAt: _c, ...fromAnOlderApp } = task;

    expect(SYNCED_ROW_SCHEMAS.tasks?.parse(fromAnOlderApp)).toMatchObject({
      completionNote: null,
      progressPct: null,
      cancelledAt: null,
    });
  });

  it('carries a cancelled task with its note and progress unchanged', async () => {
    const { store } = await openTestStore();
    const task = await store.write(async (tx) => {
      const made = await store.repos.tasks.create(tx, { title: 'Pay rent' });
      await store.repos.tasks.partlyDone(tx, made.id, 30);
      return store.repos.tasks.cancel(tx, made.id, '2026-11-20');
    });

    expect(SYNCED_ROW_SCHEMAS.tasks?.parse(task)).toEqual(task);
  });

  it('still requires the fields that are not nullable', async () => {
    const { content: _missing, ...row } = await capturedRow();

    expect(SYNCED_ROW_SCHEMAS.raw_logs?.safeParse(row).success).toBe(false);
  });
});

describe('routine rows', () => {
  async function routineRow() {
    const { store } = await openTestStore();
    return store.write((tx) =>
      store.repos.routines.create(tx, {
        title: 'Sleep',
        kind: 'assumed',
        repeatRule: { freq: 'weekly', start: '2026-11-16', byWeekday: ['monday', 'friday'] },
        windowStart: '22:30',
        windowEnd: '06:00',
      }),
    );
  }

  it('accepts a real routine unchanged', async () => {
    const row = await routineRow();

    expect(SYNCED_ROW_SCHEMAS.routines?.parse(row)).toEqual(row);
  });

  it('passes on a repeat rule from a newer app unchanged (ADR-0032)', async () => {
    const row = await routineRow();
    const newerRules = [
      { ...(row.repeatRule as object), bySetPos: [1] },
      { freq: 'hourly', start: '2026-11-16' },
    ];

    for (const repeatRule of newerRules) {
      expect(SYNCED_ROW_SCHEMAS.routines?.parse({ ...row, repeatRule })).toEqual({
        ...row,
        repeatRule,
      });
    }
  });

  it('still needs the repeat rule to be an object', async () => {
    const row = await routineRow();

    for (const repeatRule of ['FREQ=DAILY', ['daily'], null, 3]) {
      expect(SYNCED_ROW_SCHEMAS.routines?.safeParse({ ...row, repeatRule }).success).toBe(false);
    }
  });

  it('checks the window times', async () => {
    const row = await routineRow();

    expect(SYNCED_ROW_SCHEMAS.routines?.safeParse({ ...row, windowEnd: '6:00' }).success).toBe(
      false,
    );
    expect(
      SYNCED_ROW_SCHEMAS.routines?.safeParse({ ...row, windowStart: null, windowEnd: null }),
    ).toMatchObject({ success: true });
  });
});

describe('screen time rows', () => {
  async function bucketRow() {
    const { store } = await openTestStore();
    const [row] = await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        {
          loggedDate: '2026-12-18',
          hour: 23,
          app: 'Code.exe',
          appName: 'Visual Studio Code',
          projectId: null,
          tagPaths: [],
          activeSec: 600,
          switchCount: 2,
          maxStreakSec: 400,
        },
      ]),
    );
    if (!row) throw new Error('no bucket');
    return row;
  }

  it('accepts a real bucket unchanged', async () => {
    const row = await bucketRow();

    expect(SYNCED_ROW_SCHEMAS.screen_buckets?.parse(row)).toEqual(row);
  });

  it('refuses an hour outside 0–23 and negative seconds', async () => {
    const row = await bucketRow();
    const bad = [{ hour: 24 }, { hour: -1 }, { activeSec: -5 }, { maxStreakSec: -1 }];

    for (const change of bad) {
      expect(SYNCED_ROW_SCHEMAS.screen_buckets?.safeParse({ ...row, ...change }).success).toBe(
        false,
      );
    }
  });
});

describe('folded days (ADR-0043)', () => {
  const row = {
    id: '01900000-0000-5000-8000-000000000002',
    createdAt: '2027-03-25T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.001Z',
    updatedByDevice: 'pc',
    deletedAt: null,
    deviceId: 'pc',
    loggedDate: '2026-12-20',
    app: 'Code.exe',
    appName: 'Visual Studio Code',
    projectId: null,
    contextName: 'client-site',
    tagPaths: [],
    activeSec: 600,
    eveningSec: 60,
    morningSec: 0,
    switchCount: 2,
    maxStreakSec: 400,
  };

  it('accepts a folded day, and refuses negative seconds and a long name', () => {
    const schema = SYNCED_ROW_SCHEMAS.screen_days;
    expect(schema?.parse(row)).toEqual(row);
    for (const change of [
      { activeSec: -1 },
      { eveningSec: -1 },
      { morningSec: -1 },
      { contextName: 'x'.repeat(61) },
    ]) {
      expect(schema?.safeParse({ ...row, ...change }).success).toBe(false);
    }
  });
});

describe('preference rows (ADR-0040)', () => {
  const row = {
    id: '01900000-0000-5000-8000-000000000001',
    createdAt: '2026-12-25T10:00:00.000Z',
    updatedAt: '2026-12-25T10:00:00.000Z',
    updatedByDevice: 'pc-1',
    deletedAt: null,
    key: 'appearance.theme',
    value: 'journal',
  };

  it('passes on any small value, even one this version does not know', () => {
    expect(SYNCED_ROW_SCHEMAS.preferences?.parse(row)).toEqual(row);
    const newer = { ...row, value: { theme: 'ultraviolet', extra: [1, 2] } };
    expect(SYNCED_ROW_SCHEMAS.preferences?.parse(newer)).toEqual(newer);
  });

  it('refuses a bad key or a value over the size limit', () => {
    expect(SYNCED_ROW_SCHEMAS.preferences?.safeParse({ ...row, key: 'Theme!' }).success).toBe(
      false,
    );
    const big = { ...row, value: 'x'.repeat(5000) };
    expect(SYNCED_ROW_SCHEMAS.preferences?.safeParse(big).success).toBe(false);
  });
});

describe('app icon rows (ADR-0041)', () => {
  const row = {
    id: '01900000-0000-5000-8000-000000000001',
    createdAt: '2026-12-27T10:00:00.000Z',
    updatedAt: '2026-12-27T10:00:00.000Z',
    updatedByDevice: 'pc-1',
    deletedAt: null,
    app: 'Code.exe',
    png: testIconPng('a'),
    contentHash: 'abc',
  };
  const accepts = (over: object) =>
    SYNCED_ROW_SCHEMAS.app_icons?.safeParse({ ...row, ...over }).success;

  it('takes a small 48 px PNG, and a deleted row with nothing left in it', () => {
    expect(SYNCED_ROW_SCHEMAS.app_icons?.parse(row)).toEqual(row);
    expect(accepts({ deletedAt: row.updatedAt, app: '', png: '', contentHash: '' })).toBe(true);
  });

  it('refuses a picture that is too big or not a PNG', () => {
    expect(accepts({ png: testIconPng('a', 9000) })).toBe(false);
    expect(accepts({ png: 'PHN2Zy8+' })).toBe(false);
  });
});

describe('screen goal rows (ADR-0042)', () => {
  const row = {
    id: '01900000-0000-5000-8000-000000000002',
    createdAt: '2026-12-27T10:00:00.000Z',
    updatedAt: '2026-12-27T10:00:00.000Z',
    updatedByDevice: 'pc-1',
    deletedAt: null,
    subject: 'total',
    app: null,
    appName: null,
    projectId: null,
    devices: 'phone',
    direction: 'at_most',
    minutes: 120,
    onCard: true,
    onWidget: true,
    notify: false,
  };
  const schema = SYNCED_ROW_SCHEMAS.screen_goals;

  it('passes on a goal of a kind this version doesn’t know', () => {
    const newer = { ...row, subject: 'category', devices: 'tablet', direction: 'between' };
    expect(schema?.parse(newer)).toEqual(newer);
  });

  it('refuses minutes that aren’t part of a day', () => {
    expect(
      [1, 1440, 0, 1441].map((minutes) => schema?.safeParse({ ...row, minutes }).success),
    ).toEqual([true, true, false, false]);
  });
});

describe('recipe rows (ADR-0044)', () => {
  const row = {
    id: '01900000-0000-5000-8000-000000000003',
    createdAt: '2026-12-31T10:00:00.000Z',
    updatedAt: '2026-12-31T10:00:00.000Z',
    updatedByDevice: 'pc-1',
    deletedAt: null,
    kind: 'command',
    name: 'standup',
    body: { steps: [{ do: 'sync' }] },
    enabled: true,
  };
  const schema = SYNCED_ROW_SCHEMAS.recipes;

  it('passes on a kind and a step this version doesn’t know, untouched', () => {
    const newer = { ...row, kind: 'trigger', body: { every: 'day', steps: [{ do: 'timer' }] } };
    expect(schema?.parse(newer)).toEqual(newer);
  });

  it('refuses a body that isn’t an object, or is too big', () => {
    const accepts = (body: unknown) => schema?.safeParse({ ...row, body }).success;
    expect(accepts('steps')).toBe(false);
    expect(accepts([])).toBe(false);
    expect(accepts({ text: 'x'.repeat(4000) })).toBe(true);
    expect(accepts({ text: 'x'.repeat(4096) })).toBe(false);
  });
});

describe('day plan rows (ADR-0046)', () => {
  const sync = {
    id: '01900000-0000-5000-8000-000000000004',
    createdAt: '2027-01-01T10:00:00.000Z',
    updatedAt: '2027-01-01T10:00:00.000Z',
    updatedByDevice: 'pc-1',
    deletedAt: null,
  };
  const item = {
    ...sync,
    planId: '01900000-0000-5000-8000-000000000005',
    taskId: null,
    title: 'Walk',
    kind: 'break',
    startMin: 1500,
    lengthMin: 30,
    fixed: true,
    lengthSource: 'given',
    part: 'evening',
    doneAt: null,
    actualMin: null,
  };

  it('passes on free hours and kinds this version doesn’t know', () => {
    const plan = { ...sync, planDate: '2027-01-02', freeHours: [{ every: 'noon' }], notify: true };
    expect(SYNCED_ROW_SCHEMAS.day_plans?.parse(plan)).toEqual(plan);
    const newer = { ...item, kind: 'travel', lengthSource: 'calendar' };
    expect(SYNCED_ROW_SCHEMAS.plan_items?.parse(newer)).toEqual(newer);
  });

  it('refuses times outside a plan', () => {
    const accepts = (over: object) =>
      SYNCED_ROW_SCHEMAS.plan_items?.safeParse({ ...item, ...over }).success;
    expect(accepts({ startMin: 2160 })).toBe(true);
    expect(accepts({ startMin: 2161 })).toBe(false);
    expect(accepts({ startMin: -1 })).toBe(false);
    expect(accepts({ lengthMin: 0 })).toBe(false);
  });

  it('leaves out a routine’s switch that an older app didn’t send', () => {
    const routine = {
      ...sync,
      title: 'Work hours',
      kind: 'assumed',
      repeatRule: { freq: 'daily', start: '2027-01-01' },
    };
    const schema = SYNCED_ROW_SCHEMAS.routines;
    expect(schema?.parse(routine)).not.toHaveProperty('holdsTasks');
    expect(schema?.parse({ ...routine, holdsTasks: null })).toMatchObject({ holdsTasks: null });
  });
});
