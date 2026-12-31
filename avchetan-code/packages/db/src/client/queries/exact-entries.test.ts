import { expect, it } from 'vitest';
import { openTestStore } from '../../../testing';

it('counts the entries that are exactly a word', async () => {
  const { store } = await openTestStore();
  const { rawLogs } = store.repos;
  const add = (content: string) =>
    store.write((tx) =>
      rawLogs.capture(tx, { content, source: 'desktop_text', capturedTz: 'UTC' }),
    );
  for (const content of ['gym', ' Gym ', 'GYM', 'gym 45', 'gym was closed today', 'Éclair']) {
    await add(content);
  }
  const deleted = await add('gym');
  await store.write((tx) => rawLogs.softDelete(tx, deleted.id));

  expect(await store.queries.countExactEntries(store.db, 'gym')).toBe(3);
  // SQLite's own lower() leaves É as it is.
  expect(await store.queries.countExactEntries(store.db, 'éclair')).toBe(1);
  expect(await store.queries.countExactEntries(store.db, 'pill')).toBe(0);
});
