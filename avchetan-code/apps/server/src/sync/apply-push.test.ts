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
});
