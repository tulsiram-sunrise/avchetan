import { devices, focusBlocks, screenBuckets, tasks } from '@avchetan/db/pg';
import { createMonotonicClock, newId } from '@avchetan/shared';
import { ManualScheduler } from '@avchetan/shared/testing';
import { newKeyPair } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { loadServerIdentity, type ServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { registerServerDevice, serverDeviceIdOf } from '../device-keys';
import { RawDevice, SETUP_SECRET } from '../test-devices';
import {
  createScreenTimePurge,
  loadScreenTimePurged,
  purgeScreenTime,
  retireServerDevice,
} from './purge-screen-time';

const NOW = '2027-03-10T10:00:00.000Z';
const LONG_AGO = '2027-01-05T08:00:00.000Z';
const RECENT = '2027-03-01T08:00:00.000Z';
/** 30 days before `NOW`. */
const CUTOFF = '2027-02-08T10:00:00.000Z';

let database: ServerDatabase;
let identity: ServerIdentity;
const hubKey = newKeyPair();

beforeEach(async () => {
  database = await openTestDatabase();
  await database.migrate(() => NOW);
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
});

afterEach(() => database.close());

const purge = (now = NOW) => purgeScreenTime(database.db, identity.serverId, now);
const reported = () => loadScreenTimePurged(database.db, identity.serverId);

const syncFields = (seq: number, deletedAt: string | null) => ({
  id: newId(),
  createdAt: LONG_AGO,
  updatedAt: deletedAt ?? LONG_AGO,
  updatedByDevice: 'pc',
  deletedAt,
  serverSeq: seq,
});

async function bucket(seq: number, deletedAt: string | null) {
  await database.db.insert(screenBuckets).values({
    ...syncFields(seq, deletedAt),
    deviceId: 'pc',
    loggedDate: '2027-01-05',
    hour: 8,
    app: 'editor',
    appName: 'Editor',
    activeSec: 60,
    switchCount: 1,
    maxStreakSec: 60,
  });
}

async function focusBlock(seq: number, deletedAt: string | null) {
  await database.db.insert(focusBlocks).values({
    ...syncFields(seq, deletedAt),
    deviceId: 'pc',
    loggedDate: '2027-01-05',
    startedAt: LONG_AGO,
    endedAt: LONG_AGO,
    activeSec: 60,
  });
}

/** A paired device that has pulled everything up to `cursor`. */
async function device(cursor: number, removedAt: string | null = null) {
  const id = newId();
  await database.db.insert(devices).values({
    id,
    name: 'Test',
    platform: 'windows',
    lastPullCursor: cursor,
    removedAt,
  });
  return id;
}

async function seqsLeft() {
  const buckets = await database.db.select({ seq: screenBuckets.serverSeq }).from(screenBuckets);
  const blocks = await database.db.select({ seq: focusBlocks.serverSeq }).from(focusBlocks);
  return [...buckets, ...blocks].map(({ seq }) => seq).sort((a, b) => a - b);
}

describe('purgeScreenTime', () => {
  it('removes old deletions every device has, and keeps live and recently deleted rows', async () => {
    await device(100);
    await bucket(1, LONG_AGO);
    await focusBlock(2, LONG_AGO);
    await bucket(3, null);
    await bucket(4, RECENT);

    expect(await purge()).toBe(2);
    expect(await seqsLeft()).toEqual([3, 4]);
    expect(await reported()).toEqual({ purgedBefore: CUTOFF, purgedThrough: 2 });
  });

  it('waits until a deletion is more than 30 days old', async () => {
    await device(100);
    await bucket(1, CUTOFF);
    expect(await purge()).toBe(0);
    expect(await purge('2027-03-10T10:00:00.001Z')).toBe(1);
  });

  it('is held back by the device that has pulled least, until that device is removed', async () => {
    await device(100);
    const silent = await device(1);
    await bucket(1, LONG_AGO);
    await bucket(2, LONG_AGO);

    expect(await purge()).toBe(1);
    expect(await seqsLeft()).toEqual([2]);
    // It still holds a deletion that old, so devices must keep theirs.
    expect(await reported()).toEqual({ purgedBefore: LONG_AGO, purgedThrough: 1 });

    await database.db.update(devices).set({ removedAt: NOW }).where(eq(devices.id, silent));
    expect(await purge()).toBe(1);
    expect(await reported()).toEqual({ purgedBefore: CUTOFF, purgedThrough: 2 });
  });

  it('keeps the highest purged number when a later run removes nothing', async () => {
    await device(100);
    await bucket(7, LONG_AGO);
    await purge();
    await purge();
    expect((await reported()).purgedThrough).toBe(7);
  });

  it('removes nothing while no device is paired', async () => {
    await device(100, NOW);
    await bucket(1, LONG_AGO);
    expect(await purge()).toBe(0);
    expect(await reported()).toEqual({});
  });

  it('never touches another table', async () => {
    await device(100);
    await database.db
      .insert(tasks)
      .values({ ...syncFields(1, LONG_AGO), title: 'Old', origin: 'user' });
    expect(await purge()).toBe(0);
    expect(await database.db.select().from(tasks)).toHaveLength(1);
  });
});

describe('the server’s own device', () => {
  const pulledByServerDevice = (cursor: number) =>
    database.db
      .update(devices)
      .set({ lastPullCursor: cursor })
      .where(eq(devices.id, serverDeviceIdOf(identity.serverId)));

  it('holds the purge back while it runs, and not once the hub has no model', async () => {
    const clock = createMonotonicClock({ source: () => Date.parse(NOW) });
    const own = {
      deviceId: serverDeviceIdOf(identity.serverId),
      publicKey: newKeyPair().publicKey,
    };
    await registerServerDevice({ db: database.db, clock }, own);
    await device(100);
    await bucket(1, LONG_AGO);
    expect(await purge()).toBe(0);

    await retireServerDevice(database.db, identity.serverId, NOW);
    expect(await purge()).toBe(1);

    // A model again: it counts again.
    await registerServerDevice({ db: database.db, clock }, own);
    await bucket(2, LONG_AGO);
    expect(await purge()).toBe(0);
    await pulledByServerDevice(2);
    expect(await purge()).toBe(1);
  });
});

describe('the daily run and what a pull reports', () => {
  it('purges at the start and each day, and a pull says how far', async () => {
    const clock = createMonotonicClock({ source: () => Date.parse(NOW) });
    const app = createApp({
      db: database.db,
      hubKey,
      identity,
      clock,
      version: 'test',
      profile: 'hub',
      nowMs: () => Date.parse(NOW),
    });
    const phone = await RawDevice.paired(
      { db: database.db, serverId: identity.serverId, hubKey },
      (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
      { now: () => NOW },
    );
    await bucket(1, LONG_AGO);
    const first = await phone.post('/sync/pull', { cursor: 0 });
    expect(first.body).not.toHaveProperty('purgedBefore');

    const scheduler = new ManualScheduler();
    const loop = createScreenTimePurge({
      db: database.db,
      serverId: identity.serverId,
      clock,
      scheduler,
    });
    loop.start();
    await loop.wake();
    // Sent, but the phone hasn't asked from past it yet, so it may not have stored it.
    expect(await seqsLeft()).toEqual([1]);

    await phone.post('/sync/pull', { cursor: 1 });
    await loop.wake();
    expect(await seqsLeft()).toEqual([]);
    const { body } = await phone.post('/sync/pull', { cursor: 1 });
    expect(body).toMatchObject({ changes: [], purgedThrough: 1 });
    expect((body as { purgedBefore: string }).purgedBefore.slice(0, 10)).toBe('2027-02-08');
    loop.stop();
  });
});
