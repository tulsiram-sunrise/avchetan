import { fsyncSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, expect, it } from 'vitest';
import { DurableNodeFS } from './durable-node-fs';
import { durableStartParams } from './encrypted/encrypted-filesystem';
import { createPglite } from './pglite';

const root = mkdtempSync(join(tmpdir(), 'avchetan-durable-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

it('flushes each confirmed change to the disk, and opens again', async () => {
  const folder = join(root, 'db');
  let flushes = 0;
  const fs = new DurableNodeFS(folder, (fd) => {
    flushes += 1;
    fsyncSync(fd);
  });
  const db = await PGlite.create({
    fs,
    startParams: durableStartParams(PGlite.defaultStartParams),
  });
  await db.exec('create table notes (id int)');
  for (let id = 0; id < 5; id += 1) {
    const before = flushes;
    await db.query('insert into notes values ($1)', [id]);
    expect(flushes).toBeGreaterThan(before);
  }
  await db.close();

  const again = await createPglite({ folder });
  expect((await again.query('select id from notes')).rows).toHaveLength(5);
  expect((await again.query('show fsync')).rows).toEqual([{ fsync: 'on' }]);
  await again.close();
}, 60_000);
