import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { openTestStore } from '../../../testing';
import { preferences, syncOutbox } from '../../schema/sqlite/tables';
import { definePreference, preferenceId } from './preferences';

const COLOUR = definePreference('test.colour', z.enum(['red', 'blue']), 'red');

describe('preferences', () => {
  it('gives the default until one is saved, then the saved value', async () => {
    const { store } = await openTestStore();
    expect(await COLOUR.load(store.db)).toBe('red');
    await store.write((tx) => store.repos.preferences.save(tx, COLOUR, 'blue'));
    expect(await COLOUR.load(store.db)).toBe('blue');
  });

  it('keeps one row per key, the same ID on every device, and queues it for sync', async () => {
    const { store } = await openTestStore();
    await store.write((tx) => store.repos.preferences.save(tx, COLOUR, 'blue'));
    await store.write((tx) => store.repos.preferences.save(tx, COLOUR, 'red'));
    const rows = await store.db.select().from(preferences);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(preferenceId('test.colour'));
    expect(rows[0]?.value).toBe('red');
    const queued = await store.db
      .select()
      .from(syncOutbox)
      .where(
        and(
          eq(syncOutbox.tableName, 'preferences'),
          eq(syncOutbox.recordId, preferenceId('test.colour')),
        ),
      );
    expect(queued).toHaveLength(1);
  });

  it('refuses a value the schema refuses', async () => {
    const { store } = await openTestStore();
    await expect(
      store.write((tx) => store.repos.preferences.save(tx, COLOUR, 'green' as 'red')),
    ).rejects.toMatchObject({ code: 'invalid_input' });
  });

  it("reads a value it doesn't know (from a newer device) as the default, and keeps it", async () => {
    const { store } = await openTestStore();
    await store.write((tx) => store.repos.preferences.save(tx, COLOUR, 'blue'));
    await store.db
      .update(preferences)
      .set({ value: 'ultraviolet' })
      .where(eq(preferences.id, preferenceId('test.colour')));
    expect(await COLOUR.load(store.db)).toBe('red');
    const [row] = await store.db.select().from(preferences);
    expect(row?.value).toBe('ultraviolet');
  });

  it('refuses a key that is not lowercase and dotted', () => {
    expect(() => definePreference('Appearance Theme', z.string(), '')).toThrow();
  });
});
