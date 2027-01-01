import { openTestStore } from '@avchetan/db/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { applyPush, replacedColumns } from './apply-push';
import { readPull } from './read-pull';

const NOW = '2026-10-26T10:00:00.000Z';

describe('replacedColumns', () => {
  it('names only real columns, so an unknown field cannot fail the batch', () => {
    const row = { id: 'x', updatedAt: 't', title: 'Run', notAColumn: 1, toString: 2 };
    expect(replacedColumns('activities', row)).toEqual([
      ['updatedAt', 'updated_at'],
      ['title', 'title'],
    ]);
  });

  it('never replaces a raw log text, or who first wrote a row', () => {
    const row = { id: 'x', content: 'new', status: 'processed', originDeviceId: 'other' };
    expect(replacedColumns('raw_logs', row)).toEqual([['status', 'status']]);
  });
});

describe('applyPush', () => {
  let database: ServerDatabase;

  beforeEach(async () => {
    database = await openTestDatabase();
    await database.migrate(() => NOW);
  });

  afterEach(() => database.close());

  it('breaks a tie on the device ID the way clients do, byte by byte', async () => {
    const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
    const row = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, { content: 'x', source: 'desktop_text', capturedTz: 'UTC' }),
    );
    const updatedAt = '2026-10-26T10:00:10.000Z';
    // Bytes put 'Z' before 'a'; a locale's order would not. (Rows from before v0.6.0 may name
    // any device; since then the hub writes the signer's ID.)
    await applyPush(
      database.db,
      [{ table: 'raw_logs', row: { ...row, status: 'processed', updatedAt } }],
      NOW,
      'a-device',
    );
    await applyPush(
      database.db,
      [{ table: 'raw_logs', row: { ...row, status: 'error', updatedAt } }],
      NOW,
      'Z-device',
    );

    const { changes } = await readPull(database.db, 0, 10);
    expect(changes[0]?.row).toMatchObject({ status: 'processed', updatedByDevice: 'a-device' });
  });

  it('keeps a routine’s switch when an older app edits the routine (ADR-0046)', async () => {
    const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
    const row = await store.write((tx) =>
      store.repos.routines.create(tx, {
        title: 'Lunch',
        kind: 'assumed',
        repeatRule: { freq: 'daily', start: '2026-10-26' },
        holdsTasks: true,
      }),
    );
    await applyPush(database.db, [{ table: 'routines', row }], NOW, 'new-app');
    // An app from before v0.12.0 sends the row without the column.
    const { holdsTasks: _, ...older } = row;
    const updatedAt = '2026-10-26T10:00:20.000Z';
    const edited = { ...older, title: 'Late lunch', updatedAt };
    await applyPush(database.db, [{ table: 'routines', row: edited }], NOW, 'old-app');

    const { changes } = await readPull(database.db, 0, 10);
    expect(changes[0]?.row).toMatchObject({ title: 'Late lunch', holdsTasks: true });
  });

  describe('a table at a time (security spec §6)', () => {
    async function tasks(count: number) {
      const { store } = await openTestStore({ start: NOW, newId: () => crypto.randomUUID() });
      const rows = [];
      for (let n = 0; n < count; n += 1) {
        rows.push(await store.write((tx) => store.repos.tasks.create(tx, { title: `Task ${n}` })));
      }
      return rows;
    }
    const at = (seconds: number) => `2026-10-26T10:00:${String(seconds).padStart(2, '0')}.000Z`;

    it('marks as lost only the rows another device has newer', async () => {
      const [wins, retried, loses, fresh] = await tasks(4);
      if (!wins || !retried || !loses || !fresh) throw new Error('no tasks');
      await applyPush(
        database.db,
        [wins, retried, loses].map((row) => ({
          table: 'tasks',
          row: { ...row, title: 'first', updatedAt: at(10) },
        })),
        NOW,
        'device-a',
      );
      // Another device edits one of them later.
      await applyPush(
        database.db,
        [{ table: 'tasks', row: { ...loses, title: 'other device', updatedAt: at(20) } }],
        NOW,
        'device-b',
      );

      const result = await applyPush(
        database.db,
        [
          { table: 'tasks', row: { ...wins, title: 'newer', updatedAt: at(30) } },
          { table: 'tasks', row: { ...retried, title: 'first', updatedAt: at(10) } },
          { table: 'tasks', row: { ...loses, title: 'older', updatedAt: at(15) } },
          { table: 'tasks', row: { ...fresh, title: 'new', updatedAt: at(10) } },
        ],
        NOW,
        'device-a',
      );

      expect(result.rejected).toEqual([]);
      expect(result.acked).toEqual([
        { table: 'tasks', id: wins.id },
        { table: 'tasks', id: retried.id },
        { table: 'tasks', id: loses.id, lost: true },
        { table: 'tasks', id: fresh.id },
      ]);
      const { changes } = await readPull(database.db, 0, 100);
      const titles = new Map(changes.map(({ row }) => [row.id, row.title]));
      expect(titles.get(wins.id)).toBe('newer');
      expect(titles.get(loses.id)).toBe('other device');
      expect(titles.get(fresh.id)).toBe('new');
    });

    it('keeps the newest copy of a row sent twice, and the rest of the batch', async () => {
      const [twice, other] = await tasks(2);
      if (!twice || !other) throw new Error('no tasks');

      const result = await applyPush(
        database.db,
        [
          { table: 'tasks', row: { ...twice, title: 'newer', updatedAt: at(20) } },
          { table: 'tasks', row: other },
          { table: 'tasks', row: { ...twice, title: 'older', updatedAt: at(10) } },
        ],
        NOW,
        'device-a',
      );

      expect(result.acked.map(({ id }) => id)).toEqual([twice.id, other.id, twice.id]);
      const { changes } = await readPull(database.db, 0, 100);
      expect(changes.map(({ row }) => row.title)).toEqual(['newer', other.title]);
    });
  });
});
