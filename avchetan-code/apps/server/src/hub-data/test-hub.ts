import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newRecoveryKey, recoveryRecipientOf } from '@avchetan/sync';
import { afterAll, beforeAll, expect } from 'vitest';
import { openPglite, type PgliteDatabase } from '../db/client';
import { openHub } from './open-hub';
import { NOW, testHubOptions } from './test-hub-options';

export const SECRET = 'a made-up private thought';
export const ROWS = 300;

export async function countNotes({ client }: PgliteDatabase): Promise<number> {
  const { rows } = await client.query<{ n: number }>(
    `select count(*)::int as n from notes where body = '${SECRET} ' || id`,
  );
  return rows[0]?.n ?? 0;
}

export type TestHub = ReturnType<typeof testHub>;

function testHub(dir: string) {
  const options = testHubOptions(dir);
  return {
    dir,
    options,
    /** The hub's files that hold `text` as it is. */
    filesWith: (text: string) =>
      readdirSync(options.dataDir, { recursive: true, encoding: 'utf8' })
        .map((name) => join(options.dataDir, name))
        .filter((path) => statSync(path).isFile() && readFileSync(path).includes(text)),
    /** Opens the hub, checks every row is there, and closes it. */
    openAndCheck: async (encrypted: boolean) => {
      const { database, readable } = await openHub(options);
      expect(await countNotes(database)).toBe(ROWS);
      expect(readable === null).toBe(encrypted);
      await database.close();
    },
  };
}

/** For a test file: makes one readable hub with rows and a recovery key, and copies of it. */
export function readableHubs() {
  const root = mkdtempSync(join(tmpdir(), 'avchetan-switch-'));
  const original = join(root, 'original');
  const recoveryKey = newRecoveryKey();
  let made = 0;

  beforeAll(async () => {
    const database = await openPglite(original);
    await database.migrate(() => NOW);
    await database.client.exec(`
      insert into server_meta (server_id, recovery_recipient)
        values (gen_random_uuid(), '${recoveryRecipientOf(recoveryKey)}');
      create table notes (id int primary key, body text);
      insert into notes select n, '${SECRET} ' || n from generate_series(1, ${ROWS}) n;`);
    await database.close();
  }, 60_000);
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }));

  const newHub = () => {
    made += 1;
    const hub = testHub(join(root, `hub-${made}`));
    cpSync(original, hub.options.dataDir, { recursive: true });
    return hub;
  };
  return { newHub, recoveryKey };
}
