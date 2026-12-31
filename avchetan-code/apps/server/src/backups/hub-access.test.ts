import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { devices, serverMeta } from '@avchetan/db/pg';
import { newId } from '@avchetan/shared';
import { newRecoveryKey, recoveryRecipientOf } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { SETUP_SECRET, trustDevice } from '../test-devices';
import { hubAccessPath, keepHubAccess } from './hub-access';

const REMOVED_AT = '2026-12-30T10:00:00.000Z';
const OLD = recoveryRecipientOf(newRecoveryKey());
const NEW = recoveryRecipientOf(newRecoveryKey());

let dir: string;
let database: ServerDatabase;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'avchetan-access-'));
  database = await openTestDatabase();
  await database.migrate(() => REMOVED_AT);
});

afterEach(async () => {
  await database.close();
  await rm(dir, { recursive: true, force: true });
});

/** The hub starting: `restored` when its data was put back or moved in since. */
async function start(restored = false) {
  const { db } = database;
  const identity = await loadServerIdentity(db, SETUP_SECRET, { resetDataEpoch: restored });
  return { identity, changed: await keepHubAccess({ db, identity, dir }) };
}

async function pair(): Promise<string> {
  const id = newId();
  await trustDevice(database.db, { id, publicKey: newKeyPair().publicKey, platform: 'android' });
  return id;
}

const setRemoved = (id: string, removedAt: string | null) =>
  database.db.update(devices).set({ removedAt }).where(eq(devices.id, id));
const setRecipient = (recoveryRecipient: string) =>
  database.db.update(serverMeta).set({ recoveryRecipient });
const removedAt = async (id: string) => {
  const [row] = await database.db.select().from(devices).where(eq(devices.id, id));
  return row?.removedAt ? new Date(row.removedAt).toISOString() : null;
};
const recipient = async () =>
  (await database.db.select().from(serverMeta))[0]?.recoveryRecipient ?? null;

describe('who may reach the hub, after older data is put back', () => {
  it('keeps a removed device out, and the newer recovery key', async () => {
    const lost = await pair();
    const kept = await pair();
    const { changed } = await start();
    await setRecipient(NEW);
    await setRemoved(lost, REMOVED_AT);
    await changed();
    // The backup is from before both.
    await setRecipient(OLD);
    await setRemoved(lost, null);

    await start(true);

    expect(await removedAt(lost)).toBe(REMOVED_AT);
    expect(await removedAt(kept)).toBeNull();
    expect(await recipient()).toBe(NEW);
  });

  it('remembers a removed device that a first backup did not hold, for a second one', async () => {
    const lost = await pair();
    const { changed } = await start();
    await setRemoved(lost, REMOVED_AT);
    await changed();
    const [row] = await database.db.select().from(devices).where(eq(devices.id, lost));
    if (!row) throw new Error('no device');
    await database.db.delete(devices).where(eq(devices.id, lost));
    await start(true);

    await database.db.insert(devices).values({ ...row, removedAt: null });
    await start(true);

    expect(await removedAt(lost)).toBe(REMOVED_AT);
  });

  it('lets a device back in that paired again', async () => {
    const phone = await pair();
    const { changed } = await start();
    await setRemoved(phone, REMOVED_AT);
    await changed();
    await setRemoved(phone, null);
    await changed();

    await start(true);

    expect(await removedAt(phone)).toBeNull();
  });

  it('believes the data, not the file, when nothing was put back', async () => {
    const phone = await pair();
    const { changed } = await start();
    await setRemoved(phone, REMOVED_AT);
    await setRecipient(OLD);
    await changed();
    // Changed without the file being written, such as on a full disk.
    await setRemoved(phone, null);
    await setRecipient(NEW);

    await start();

    expect(await removedAt(phone)).toBeNull();
    expect(await recipient()).toBe(NEW);
  });

  it('starts without a file, with a damaged one, and with another hub’s beside it', async () => {
    const phone = await pair();
    const { identity } = await start(true);
    const path = hubAccessPath(dir, identity.serverId);
    await writeFile(path, '{"version":1,');
    await writeFile(hubAccessPath(dir, newId()), 'another hub');

    await start(true);

    expect(await removedAt(phone)).toBeNull();
    expect(JSON.parse(await readFile(path, 'utf8'))).toMatchObject({ version: 1, removed: [] });
  });

  it('never stops the hub when the folder cannot be written', async () => {
    const file = join(dir, 'a-file');
    await writeFile(file, '');
    const { db } = database;
    const identity = await loadServerIdentity(db, SETUP_SECRET);
    const changed = await keepHubAccess({ db, identity, dir: file });
    await expect(changed()).resolves.toBeUndefined();
  });
});
