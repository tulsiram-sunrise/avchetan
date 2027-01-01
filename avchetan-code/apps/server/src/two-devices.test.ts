import {
  buildExtractionInput,
  captureEntry,
  createUndoStack,
  findTaught,
  loadVocabulary,
  parseCommand,
  planTaught,
  runWrite,
  type TaughtDeps,
} from '@avchetan/core';
import { devices, tasks as serverTasks } from '@avchetan/db/pg';
import {
  type ClientStore,
  type ExtractionPlan,
  planItemDone,
  planItemTitle,
  SYNCED_TABLES,
  seedCategoryId,
  setSyncState,
} from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock, type HttpFetch } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import {
  createSyncEngine,
  loadPairingLink,
  loadServerStatus,
  loadSyncStatus,
  pairWithLink,
  pairWithSetupSecret,
  type SyncEngine,
  saveServerUrls,
} from '@avchetan/sync';
import { encodeKey, type KeyPair, newKeyPair, SEALED_CONTENT_TYPE } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from './app';
import { loadServerIdentity, type ServerIdentity } from './auth';
import type { ServerDatabase } from './db/client';
import { openTestDatabase } from './db/testing';
import { openSealedBody, pairStore, SETUP_SECRET } from './test-devices';

const hubKey = newKeyPair();
const URL = 'https://hub.test';
const START = '2026-10-26T10:00:00.000Z';

type Device = {
  store: ClientStore;
  engine: SyncEngine;
  advance: (ms: number) => void;
  network: FakeNetworkMonitor;
  secrets: MemorySecretStore;
};

let database: ServerDatabase;
let serverFetch: HttpFetch;
let serverMs: number;
let identity: ServerIdentity;

type Hub = { db: ServerDatabase['db']; serverId: string; hubKey: KeyPair };
const hub = (): Hub => ({ db: database.db, serverId: identity.serverId, hubKey });

beforeEach(async () => {
  database = await openTestDatabase();
  serverMs = Date.parse(START);
  const clock = createMonotonicClock({ source: () => serverMs });
  await database.migrate(() => clock.now());
  identity = await loadServerIdentity(database.db, SETUP_SECRET);
  const app = createApp({
    db: database.db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    nowMs: () => serverMs,
    pairing: { urls: () => [URL] },
  });
  serverFetch = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));
});

afterEach(() => database.close());

async function device(
  fetch: HttpFetch = (input, init) => serverFetch(input, init),
  start = START,
  options: { platform?: 'android' | 'windows'; hub?: Hub } = {},
) {
  const platform = options.platform ?? 'android';
  const { store, advance } = await openTestStore({ start, newId: () => crypto.randomUUID() });
  const secrets = new MemorySecretStore();
  const network = new FakeNetworkMonitor();
  await pairStore(options.hub ?? hub(), store, secrets, { urls: [URL], platform });
  const engine = createSyncEngine({
    store,
    fetch,
    secrets,
    network,
    scheduler: new ManualScheduler(),
    device: { name: 'Test', platform, extractionMode: 'self' },
  });
  return { store, engine, advance, network, secrets } satisfies Device;
}

/** A hand edit, as the apps make it: through core's shared writes. */
const byHand = (each: Device) => ({
  store: each.store,
  today: () => '2026-10-26',
  textSource: 'mobile_text' as const,
});

const capture = ({ store }: Device, content: string) =>
  store.write((tx) =>
    store.repos.rawLogs.capture(tx, { content, source: 'mobile_text', capturedTz: 'UTC' }),
  );

const addTask = ({ store }: Device, title: string) =>
  store.write((tx) => store.repos.tasks.create(tx, { title }));

async function snapshot({ store }: Device) {
  const tables = Object.entries(SYNCED_TABLES);
  const rows = await Promise.all(
    tables.map(async ([name, table]) => {
      const found = (await store.db.select().from(table)) as { id: string }[];
      return [name, found.sort((a, b) => a.id.localeCompare(b.id))] as const;
    }),
  );
  return Object.fromEntries(rows);
}

const titles = async ({ store }: Device) =>
  (await store.db.query.tasks.findMany({ where: (t, { isNull }) => isNull(t.deletedAt) })).map(
    (task) => task.title,
  );

async function converge(...devices: Device[]) {
  for (let round = 0; round < 2; round += 1) {
    for (const each of devices) await each.engine.syncNow();
  }
}

describe('pairing', () => {
  const PHONE = { name: 'Phone', platform: 'android', extractionMode: 'self' } as const;

  it('pairs a new phone from the desktop’s code, once, and the phone syncs as itself', async () => {
    const desktop = await device(undefined, START, { platform: 'windows' });
    await desktop.engine.syncNow();
    const fromDesktop = { store: desktop.store, fetch: serverFetch, secrets: desktop.secrets };
    const link = await loadPairingLink(fromDesktop);

    const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
    const secrets = new MemorySecretStore();
    await pairWithLink({ store, fetch: serverFetch, secrets, device: PHONE }, link);
    const engine = createSyncEngine({
      store,
      fetch: serverFetch,
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: PHONE,
    });
    await engine.syncNow();
    expect((await loadSyncStatus(store)).state).toBe('synced');
    const { devices: listed } = await loadServerStatus(fromDesktop);
    expect(listed.map((d) => d.name).sort()).toEqual(['Phone', 'Test']);

    // A photo of the code is no use afterwards.
    const later = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
    await expect(
      pairWithLink(
        { store: later.store, fetch: serverFetch, secrets: new MemorySecretStore(), device: PHONE },
        link,
      ),
    ).rejects.toMatchObject({ code: 'pairing_code_refused' });
  });

  it('gives a phone no code to pair another device with', async () => {
    const phone = await device();
    await phone.engine.syncNow();

    await expect(
      loadPairingLink({ store: phone.store, fetch: serverFetch, secrets: phone.secrets }),
    ).rejects.toMatchObject({ code: 'pairing_code_not_allowed' });
  });

  it('pairs a PC with the setup secret and the key from the setup guide', async () => {
    const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
    const secrets = new MemorySecretStore();
    const pc = { name: 'Laptop', platform: 'windows', extractionMode: 'self' } as const;

    await pairWithSetupSecret(
      { store, fetch: serverFetch, secrets, device: pc },
      {
        url: URL,
        hubPublicKey: encodeKey(hubKey.publicKey),
        secret: SETUP_SECRET,
        trustLocalNetwork: false,
      },
    );

    const engine = createSyncEngine({
      store,
      fetch: serverFetch,
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: pc,
    });
    await engine.syncNow();
    expect((await loadSyncStatus(store)).state).toBe('synced');
  });
});

/** The server starting again on the same database, as after a restore or a move. */
async function restartServer(options: { resetDataEpoch: boolean }) {
  const clock = createMonotonicClock({ source: () => serverMs });
  identity = await loadServerIdentity(database.db, SETUP_SECRET, options);
  const app = createApp({
    db: database.db,
    hubKey,
    identity,
    clock,
    version: 'test',
    profile: 'hub',
    nowMs: () => serverMs,
    pairing: { urls: () => [URL] },
  });
  serverFetch = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));
}

describe('what travels (ADR-0035)', () => {
  it('no token: every request after the health check is sealed, and its URL names only the route', async () => {
    const sent: { url: string; authorization: string | null; type: string | null; body: string }[] =
      [];
    const watching: HttpFetch = (input, init) => {
      const headers = new Headers(init?.headers);
      const body = init?.body instanceof Uint8Array ? new TextDecoder().decode(init.body) : '';
      sent.push({
        url: String(input),
        authorization: headers.get('authorization'),
        type: headers.get('content-type'),
        body,
      });
      return serverFetch(input, init);
    };
    const phone = await device(watching);
    await capture(phone, 'a private entry');

    await phone.engine.syncNow();

    const signedIn = sent.filter(({ url }) => !url.includes('/v2/health'));
    expect(signedIn.map(({ url }) => new globalThis.URL(url).pathname)).toEqual(
      expect.arrayContaining(['/v2/devices/register', '/v2/sync/push', '/v2/sync/pull']),
    );
    for (const request of signedIn) {
      expect(request.authorization).toBeNull();
      expect(request.type).toBe(SEALED_CONTENT_TYPE);
      expect(new globalThis.URL(request.url).search).toBe('');
      expect(request.body).not.toContain('private');
    }
  });
});

describe('a server whose data went back in time', () => {
  it('gets everything again from its devices when its data epoch changes', async () => {
    const desktop = await device();
    const phone = await device();
    await addTask(desktop, 'Before the snapshot');
    await converge(desktop, phone);
    await addTask(desktop, 'After the snapshot');
    await desktop.engine.syncNow();

    // Restoring a snapshot from before the second task: the server no longer has it.
    await database.db.delete(serverTasks).where(eq(serverTasks.title, 'After the snapshot'));
    await restartServer({ resetDataEpoch: true });
    await converge(desktop, phone);

    expect((await titles(phone)).sort()).toEqual(['After the snapshot', 'Before the snapshot']);
    const onServer = await database.db.select({ title: serverTasks.title }).from(serverTasks);
    expect(onServer.map((t) => t.title).sort()).toEqual([
      'After the snapshot',
      'Before the snapshot',
    ]);
  });

  it('carries on as before when only the server restarted', async () => {
    const desktop = await device();
    await addTask(desktop, 'Kept');
    await desktop.engine.syncNow();
    const before = await desktop.store.sync.getState('pull_cursor');
    const resend = vi.spyOn(desktop.store.sync, 'enqueueEverything');

    await restartServer({ resetDataEpoch: false });
    await desktop.engine.syncNow();

    expect(await desktop.store.sync.getState('pull_cursor')).toBe(before);
    expect(resend).not.toHaveBeenCalled();
  });

  it("doesn't send everything again from a device that never saw an epoch", async () => {
    const desktop = await device();
    await desktop.engine.syncNow();
    // A device from before data epochs existed.
    await desktop.store.write((tx) => setSyncState(tx, 'data_epoch', ''));
    const resend = vi.spyOn(desktop.store.sync, 'enqueueEverything');

    await restartServer({ resetDataEpoch: true });
    await desktop.engine.syncNow();

    expect(resend).not.toHaveBeenCalled();
    expect(await desktop.store.sync.getState('data_epoch')).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe('two devices and a server', () => {
  it('brings a capture from one device to the other', async () => {
    const phone = await device();
    const desktop = await device();
    const log = await capture(phone, 'an entry');

    await converge(phone, desktop);

    const received = await desktop.store.db.query.rawLogs.findFirst();
    expect(received).toEqual(log);
    expect(await phone.store.sync.listOutbox()).toEqual([]);
    expect((await loadSyncStatus(phone.store)).state).toBe('synced');
  });

  it('ends with identical rows on both sides', async () => {
    const phone = await device();
    const desktop = await device();
    await capture(phone, 'from the phone');
    await addTask(desktop, 'from the desktop');

    await converge(phone, desktop);

    expect(await snapshot(phone)).toEqual(await snapshot(desktop));
  });

  it('takes a taught command to the other device, and its new name and deletion', async () => {
    const [desktop, phone] = [await device(), await device()];
    const recipe = {
      kind: 'command' as const,
      name: 'standup',
      body: {
        steps: [{ do: 'show' as const, what: 'tasks_done' as const, when: 'yesterday' as const }],
      },
    };
    const onPhone = async () =>
      (await phone.store.repos.recipes.list(phone.store.db)).map(({ name, body }) => ({
        name,
        body,
      }));
    const saved = await runWrite(byHand(desktop), 'recipe.save', { recipe });
    await converge(desktop, phone);
    expect(await onPhone()).toEqual([{ name: 'standup', body: recipe.body }]);

    const renamed = await runWrite(byHand(desktop), 'recipe.save', {
      recipe: { ...recipe, name: 'morning' },
      replaces: saved.id,
    });
    await converge(desktop, phone);
    expect(await onPhone()).toEqual([{ name: 'morning', body: recipe.body }]);

    await runWrite(byHand(phone), 'recipe.remove', { id: renamed.id });
    await converge(phone, desktop);
    expect(await desktop.store.repos.recipes.list(desktop.store.db)).toEqual([]);
  });

  it('shows a plan made on the PC on the phone, where done finishes the task on both', async () => {
    const [desktop, phone] = [await device(), await device()];
    const planDate = '2026-10-26';
    await runWrite(byHand(desktop), 'plan.save', {
      days: [
        {
          planDate,
          freeHours: [{ from: 600, to: 1080 }],
          items: [
            {
              newTask: true,
              title: 'Report',
              startMin: 600,
              lengthMin: 60,
              fixed: false,
              lengthSource: 'given',
              part: null,
            },
          ],
        },
      ],
    });
    await converge(desktop, phone);
    const onPhone = await phone.store.repos.dayPlans.on(phone.store.db, planDate);
    expect(onPhone?.items.map(planItemTitle)).toEqual(['Report']);

    const id = onPhone?.items[0]?.item.id ?? '';
    await runWrite(byHand(phone), 'planItem.setDone', { id, done: true });
    await converge(phone, desktop);
    const onDesktop = await desktop.store.repos.dayPlans.on(desktop.store.db, planDate);
    expect(onDesktop?.items.map(planItemDone)).toEqual([true]);
  });

  it('makes one plan of two made offline for the same day', async () => {
    const [desktop, phone] = [await device(), await device()];
    const planDate = '2026-10-26';
    for (const [each, title] of [
      [desktop, 'Walk'],
      [phone, 'Read'],
    ] as const) {
      await runWrite(byHand(each), 'plan.save', {
        days: [
          {
            planDate,
            freeHours: [{ from: 600, to: 1080 }],
            items: [
              {
                taskId: null,
                title,
                kind: 'break',
                startMin: 600,
                lengthMin: 30,
                fixed: false,
                lengthSource: 'given',
                part: null,
              },
            ],
          },
        ],
      });
    }
    await converge(desktop, phone);
    for (const { store } of [desktop, phone]) {
      const plan = await store.repos.dayPlans.on(store.db, planDate);
      expect(plan?.items.map(planItemTitle).sort()).toEqual(['Read', 'Walk']);
    }
  });

  it('runs what the PC taught on the phone, and one undo there takes it back on both', async () => {
    const phone = await device();
    const desktop = await device();
    await addTask(desktop, 'Water the plants');
    const steps = [
      { do: 'done' as const, words: 'plants' },
      { do: 'add_task' as const, title: 'Pack lunch', due: 'tomorrow' as const },
      { do: 'log' as const, text: 'Left the office' },
    ];
    const gym = {
      title: 'Workout',
      categoryId: seedCategoryId('health'),
      projectId: null,
      tagPaths: [],
      metrics: { duration_min: 60 },
      numberMetric: 'duration_min',
    };
    const write = byHand(desktop);
    await runWrite(write, 'recipe.save', {
      recipe: { kind: 'command', name: 'leaving', body: { steps } },
    });
    await runWrite(write, 'recipe.save', { recipe: { kind: 'shortcut', name: 'gym', body: gym } });
    await converge(desktop, phone);

    const { store } = phone;
    const deps: TaughtDeps = {
      write: { ...byHand(phone), textSource: 'mobile_text' },
      words: { device: 'phone', syncPlace: 'More → Sync' },
      today: () => '2026-10-26',
      timeZone: () => 'UTC',
      makeBrief: async () => 'made',
      syncNow: async () => 'synced',
      openDays: async () => {},
      openSearch: async () => {},
      lockNow: async () => 'Locked',
      changed: () => {},
      captured: () => {},
      open: { platform: 'phone', places: [], open: async () => {} },
      undo: createUndoStack(),
    };
    const parsed = parseCommand('/leaving');
    const recipe = parsed && findTaught(parsed, await store.repos.recipes.list(store.db));
    if (!recipe) throw new Error('the phone does not know /leaving');
    const plan = planTaught(deps, recipe, '', await store.queries.openTasks(store.db));
    if (plan.kind !== 'run') throw new Error(`expected a run plan, got ${plan.kind}`);
    const { undo } = await plan.run();
    await converge(phone, desktop);
    const entries = async ({ store: { queries, db } }: Device) =>
      (await queries.recentRawLogs(db, { limit: 10 })).map(({ content }) => content);
    const open = async ({ store: { queries, db } }: Device) =>
      (await queries.openTasks(db)).map(({ title }) => title);
    expect(await open(desktop)).toEqual(['Pack lunch']);
    expect(await entries(desktop)).toEqual(['Left the office']);

    await undo?.();
    await converge(phone, desktop);
    for (const each of [phone, desktop]) {
      expect(await open(each)).toEqual(['Water the plants']);
      expect(await entries(each)).toEqual([]);
    }

    // A shortcut's entry reaches the PC organized, with its activity: no model on either.
    const saved = await captureEntry(store, {
      content: 'gym 45',
      source: 'mobile_text',
      capturedTz: 'UTC',
      explicitTagPaths: [],
    });
    await converge(phone, desktop);
    expect(await desktop.store.queries.pendingCount(desktop.store.db)).toBe(0);
    const found = await desktop.store.queries.extractedFrom(desktop.store.db, [saved.id]);
    expect(found.activities).toMatchObject([{ title: 'Workout', metrics: { duration_min: 45 } }]);
  });

  it('lets the later of two offline edits win everywhere', async () => {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(phone, 'original');
    await converge(phone, desktop);

    await phone.store.write((tx) =>
      phone.store.repos.tasks.editByUser(tx, task.id, { title: 'earlier' }),
    );
    desktop.advance(5_000);
    await desktop.store.write((tx) =>
      desktop.store.repos.tasks.editByUser(tx, task.id, { title: 'later' }),
    );
    serverMs += 5_000;

    await converge(phone, desktop);

    expect(await titles(phone)).toEqual(['later']);
    expect(await titles(desktop)).toEqual(['later']);
  });

  it('lets a later delete beat an earlier edit', async () => {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(phone, 'original');
    await converge(phone, desktop);

    await phone.store.write((tx) =>
      phone.store.repos.tasks.editByUser(tx, task.id, { title: 'edited' }),
    );
    desktop.advance(5_000);
    await desktop.store.write((tx) => desktop.store.repos.tasks.softDelete(tx, task.id));
    serverMs += 5_000;

    await converge(phone, desktop);

    expect(await titles(phone)).toEqual([]);
    expect(await titles(desktop)).toEqual([]);
  });

  it('lets an edit made after pulling beat a row from a faster clock', async () => {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(desktop, 'original');
    desktop.advance(60_000);
    serverMs += 60_000;
    await desktop.store.write((tx) =>
      desktop.store.repos.tasks.editByUser(tx, task.id, { title: 'from the fast clock' }),
    );
    await converge(desktop, phone);

    // The phone's own clock is still a minute behind.
    await phone.store.write((tx) =>
      phone.store.repos.tasks.editByUser(tx, task.id, { title: 'made later, on the phone' }),
    );
    await converge(phone, desktop);

    expect(await titles(desktop)).toEqual(['made later, on the phone']);
  });

  it('survives an ack lost on the way back', async () => {
    let dropNextPush = true;
    const phone = await device(async (input, init) => {
      const response = await serverFetch(input, init);
      if (String(input).endsWith('/sync/push') && dropNextPush) {
        dropNextPush = false;
        throw new TypeError('connection dropped');
      }
      return response;
    });
    const desktop = await device();
    await capture(phone, 'an entry');

    await phone.engine.syncNow();
    expect((await loadSyncStatus(phone.store)).state).toBe('failed');
    expect((await phone.store.sync.listOutbox()).length).toBeGreaterThan(0);
    await converge(phone, desktop);

    expect(await phone.store.sync.listOutbox()).toEqual([]);
    expect(await desktop.store.db.query.rawLogs.findMany()).toHaveLength(1);
  });

  it('keeps an edit made while its push was in flight', async () => {
    let edit: (() => Promise<unknown>) | null = null;
    const phone = await device(async (input, init) => {
      const response = await serverFetch(input, init);
      if (String(input).endsWith('/sync/push') && edit) {
        await edit();
        edit = null;
      }
      return response;
    });
    const desktop = await device();
    const task = await addTask(phone, 'original');
    edit = () => {
      phone.advance(1_000);
      return phone.store.write((tx) =>
        phone.store.repos.tasks.editByUser(tx, task.id, { title: 'edited in flight' }),
      );
    };

    await phone.engine.syncNow();
    await converge(phone, desktop);

    expect(await titles(desktop)).toEqual(['edited in flight']);
  });

  it('holds a row back when the device clock is far ahead, and says so', async () => {
    const phone = await device();
    await phone.engine.syncNow();
    phone.advance(10 * 60_000);
    await addTask(phone, 'from the future');

    await phone.engine.syncNow();

    expect((await loadSyncStatus(phone.store)).clockSkew).toBe(true);
    expect(await phone.store.sync.listOutbox()).toHaveLength(1);
  });

  it('gives a new device everything, across pages', async () => {
    const phone = await device();
    for (let i = 0; i < 120; i += 1) await addTask(phone, `task ${i}`);
    await phone.engine.syncNow();

    const desktop = await device();
    await desktop.engine.syncNow();

    expect(await titles(desktop)).toHaveLength(120);
  });

  it('keeps a renamed default category when a new device joins later', async () => {
    const desktop = await device();
    const seed = await desktop.store.db.query.categories.findFirst({
      where: (c, { eq }) => eq(c.origin, 'seed'),
    });
    if (!seed) throw new Error('no seed category');
    await desktop.store.write((tx) =>
      desktop.store.repos.categories.rename(tx, seed.id, 'Renamed'),
    );
    await desktop.engine.syncNow();

    // Set up a day later, so its own copy of the default categories is newer than the rename.
    const phone = await device(undefined, '2026-10-27T10:00:00.000Z');
    serverMs += 86_400_000;
    await converge(phone, desktop);

    const nameOn = async ({ store }: Device) =>
      (await store.db.query.categories.findFirst({ where: (c, { eq }) => eq(c.id, seed.id) }))
        ?.name;
    expect(await nameOn(phone)).toBe('Renamed');
    expect(await nameOn(desktop)).toBe('Renamed');
  });

  it('does not put pulled rows back in the outbox', async () => {
    const phone = await device();
    const desktop = await device();
    await capture(phone, 'an entry');
    await phone.engine.syncNow();

    const outboxBefore = (await desktop.store.sync.listOutbox()).length;
    await desktop.engine.syncNow();
    await desktop.engine.syncNow();

    expect(outboxBefore).toBeGreaterThan(0);
    expect(await desktop.store.sync.listOutbox()).toEqual([]);
  });

  it('waits for the user once the hub no longer knows this device, instead of retrying', async () => {
    const phone = await device();
    await phone.engine.syncNow();
    await capture(phone, 'kept for later');
    await database.db.delete(devices).where(eq(devices.id, phone.store.deviceId));

    await phone.engine.syncNow();

    expect((await loadSyncStatus(phone.store)).state).toBe('unauthorized');
    expect(await phone.store.sync.listOutbox()).not.toEqual([]);
  });

  it('stays quiet while offline or not configured', async () => {
    const spy = vi.fn(serverFetch);
    const phone = await device(spy);
    phone.network.setOnline(false);
    await phone.engine.syncNow();
    expect((await loadSyncStatus(phone.store)).state).toBe('offline');
    expect(spy).not.toHaveBeenCalled();

    const { store } = await openTestStore();
    const unconfigured = createSyncEngine({
      store,
      fetch: spy,
      secrets: new MemorySecretStore(),
      network: phone.network,
      scheduler: new ManualScheduler(),
      device: { name: 'Test', platform: 'android', extractionMode: 'self' },
    });
    await unconfigured.syncNow();
    expect((await loadSyncStatus(store)).state).toBe('not_configured');
  });

  it('sends its whole history to a new server it moves to', async () => {
    let target = serverFetch;
    const phone = await device((input, init) => target(input, init));
    await capture(phone, 'Walked to the park');
    await phone.engine.syncNow();

    // A fresh server (a cloud one, or a rebuilt hub) with its own key.
    const fresh = await openTestDatabase();
    const clock = createMonotonicClock({ source: () => serverMs });
    await fresh.migrate(() => clock.now());
    const freshIdentity = await loadServerIdentity(fresh.db, SETUP_SECRET);
    const freshHub: Hub = { db: fresh.db, serverId: freshIdentity.serverId, hubKey: newKeyPair() };
    const app = createApp({
      db: fresh.db,
      hubKey: freshHub.hubKey,
      identity: freshIdentity,
      clock,
      version: 'test',
      profile: 'cloud',
      nowMs: () => serverMs,
      pairing: { urls: () => [URL] },
    });
    target = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));
    try {
      // Sync alone won't move to a different server at the same address: the user pairs again.
      await phone.engine.syncNow();
      expect((await loadSyncStatus(phone.store)).state).toBe('wrong_server');
      await pairStore(freshHub, phone.store, phone.secrets, { urls: [URL], platform: 'android' });
      await phone.engine.syncNow();
      const laptop = await device(target, START, { hub: freshHub });
      await laptop.engine.syncNow();
      const contents = await laptop.store.db.query.rawLogs.findMany();
      expect(contents.map((log) => log.content)).toEqual(['Walked to the park']);
    } finally {
      await fresh.close();
    }
  });

  it('uses the next address when the first is down', async () => {
    const phone = await device(async (input, init) => {
      if (String(input).startsWith('https://down.test')) throw new TypeError('no route');
      return serverFetch(input, init);
    });
    await saveServerUrls(phone.store, ['https://down.test/', URL], false);

    await phone.engine.syncNow();

    expect((await loadSyncStatus(phone.store)).state).toBe('synced');
  });
});

describe('corrections across devices (ADR-0027)', () => {
  /** What the model made of the entry: a wrong category and a task that isn't one. */
  const organized = (rawLogId: string): ExtractionPlan => ({
    rawLogId,
    status: 'processed',
    model: 'mock:model',
    version: 3,
    activities: [
      {
        categoryId: seedCategoryId('other'),
        title: 'Pool',
        notes: null,
        metrics: {},
        loggedDate: '2026-10-26',
        projectId: null,
        tagPaths: [],
      },
    ],
    tasks: [
      {
        categoryId: null,
        title: 'Think about swimming',
        notes: null,
        dueDate: null,
        projectId: null,
        tagPaths: [],
      },
    ],
    logTagPaths: [],
    entities: [],
    newCategory: null,
    categorySuggestion: null,
    choreTicks: [],
  });

  async function correctOnPhone(phone: Device) {
    const log = await capture(phone, 'swam 20 laps at the pool');
    await phone.store.write((tx) => phone.store.repos.extraction.apply(tx, organized(log.id)));
    const {
      activities: [activity],
      tasks: [task],
    } = await phone.store.queries.extractedFrom(phone.store.db, [log.id]);
    if (!activity || !task) throw new Error('expected the entry to be organized');
    await phone.store.write((tx) =>
      phone.store.repos.activities.editByUser(tx, activity.id, {
        title: 'Swim',
        categoryId: seedCategoryId('workout'),
      }),
    );
    await phone.store.write((tx) => phone.store.repos.tasks.deleteByUser(tx, task.id));
    return log;
  }

  /** The examples the device would put in the prompt for a new entry. */
  async function examplesFor({ store }: Device, content: string) {
    const vocabulary = await loadVocabulary(
      store,
      { includePrivate: false },
      { corrections: true },
    );
    const input = buildExtractionInput(
      { id: 'new', content, context: {}, capturedAt: START, capturedTz: 'UTC', privacy: 'normal' },
      vocabulary,
    );
    return input.corrections;
  }

  it('a fix made on the phone teaches the desktop', async () => {
    const phone = await device();
    const desktop = await device();
    await correctOnPhone(phone);

    await converge(phone, desktop);

    expect(await examplesFor(desktop, 'swam 30 laps at the pool')).toEqual([
      'Past entry (2026-10-26): swam 20 laps at the pool\nactivity: workout | Swim\nnot task: Think about swimming',
    ]);
  });

  it('Forget on one device stops the example on the other', async () => {
    const phone = await device();
    const desktop = await device();
    const log = await correctOnPhone(phone);
    await converge(phone, desktop);

    await desktop.store.write((tx) => desktop.store.repos.rawLogs.forgetExample(tx, log.id));
    await converge(desktop, phone);

    expect(await examplesFor(phone, 'swam 30 laps at the pool')).toEqual([]);
  });
});

describe('a column added in an update (private tags)', () => {
  /** The phone holds the tag as an app without the column left it: not private. */
  async function phoneWithOldRow() {
    const desktop = await device();
    const phone = await device();
    const tag = await desktop.store.write((tx) =>
      desktop.store.repos.tags.ensurePath(tx, 'health'),
    );
    await desktop.store.write((tx) => desktop.store.repos.tags.setMakesPrivate(tx, tag.id, true));
    await converge(desktop, phone);
    await phone.store.write((tx) =>
      tx.run(`UPDATE tags SET makes_private = 0 WHERE id = '${tag.id}'`),
    );
    return { desktop, phone };
  }

  it('fills it in on the first pull after the update', async () => {
    const { phone } = await phoneWithOldRow();
    await phone.store.sync.setState('pulled_columns', 'columns of the older app');

    await phone.engine.syncNow();

    expect(await phone.store.repos.tags.privatePaths(phone.store.db)).toEqual(['health']);
    expect(await phone.store.sync.listOutbox()).toEqual([]);
  });

  it('pulls everything only once', async () => {
    const { phone } = await phoneWithOldRow();
    // Already caught up: a row of the same version is left alone, as on every normal pull.
    await phone.engine.syncNow();

    expect(await phone.store.repos.tags.privatePaths(phone.store.db)).toEqual([]);
  });
});

describe('a long first download', () => {
  it('reports how far it got after each page, and ends with null', async () => {
    const desktop = await device();
    for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']) {
      await addTask(desktop, title);
    }
    await desktop.engine.syncNow();

    const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
    const secrets = new MemorySecretStore();
    await pairStore(hub(), store, secrets, { urls: [URL] });
    const onPullProgress = vi.fn();
    const phone = createSyncEngine({
      store,
      fetch: (input, init) => serverFetch(input, init),
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: { name: 'Phone', platform: 'android', extractionMode: 'self' },
      onPullProgress,
      pullPageSize: 3,
    });
    await phone.syncNow();

    const reports = onPullProgress.mock.calls.map(([progress]) => progress);
    expect(reports.at(-1)).toBeNull();
    const steps = reports.slice(0, -1) as { done: number; total: number }[];
    expect(steps.length).toBeGreaterThan(1);
    // The same total throughout, three more each page, never past the total.
    const total = steps[0]?.total ?? 0;
    expect(steps.every((step) => step.total === total)).toBe(true);
    expect(steps.map((step) => step.done)).toEqual(steps.map((_, index) => (index + 1) * 3));
    expect(steps.at(-1)?.done).toBeLessThan(total);
    expect((await titles({ store } as Device)).sort()).toEqual(
      ['Five', 'Four', 'One', 'Seven', 'Six', 'Three', 'Two'].sort(),
    );
  });
});

describe('an interrupted first download', () => {
  it('goes on from the last page it saved, not from the start', async () => {
    const desktop = await device();
    for (const title of ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven']) {
      await addTask(desktop, title);
    }
    await desktop.engine.syncNow();

    // The phone's connection drops on its third pull, as a lost Wi-Fi or a rate limit would.
    const cursors: number[] = [];
    let pulls = 0;
    let dropped = false;
    const flaky: HttpFetch = async (input, init) => {
      const url = new globalThis.URL(String(input));
      if (url.pathname === '/v2/sync/pull') {
        const body = (await openSealedBody(hub(), url, init)) as { cursor: number };
        cursors.push(body.cursor);
        pulls += 1;
        if (pulls === 3 && !dropped) {
          dropped = true;
          return Promise.reject(new TypeError('Network request failed'));
        }
      }
      return serverFetch(input, init);
    };
    const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
    const secrets = new MemorySecretStore();
    await pairStore(hub(), store, secrets, { urls: [URL] });
    const phone = createSyncEngine({
      store,
      fetch: flaky,
      secrets,
      network: new FakeNetworkMonitor(),
      scheduler: new ManualScheduler(),
      device: { name: 'Phone', platform: 'android', extractionMode: 'self' },
      pullPageSize: 3,
    });

    await phone.syncNow().catch(() => undefined);
    const savedBeforeDrop = cursors[2] ?? 0;
    expect(savedBeforeDrop).toBeGreaterThan(0);
    cursors.length = 0;

    await phone.syncNow();
    // The second run starts where the first stopped: the page that failed, not cursor 0.
    expect(cursors[0]).toBe(savedBeforeDrop);
    expect((await titles({ store } as Device)).sort()).toEqual(
      ['Five', 'Four', 'One', 'Seven', 'Six', 'Three', 'Two'].sort(),
    );
  });
});

describe('edits made on two devices (ADR-0034)', () => {
  async function editedOnBoth() {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(phone, 'original');
    await converge(phone, desktop);
    // Both offline: the phone's edit first, the desktop's later, and the desktop syncs first.
    await runWrite(byHand(phone), 'task.edit', { id: task.id, title: 'from the phone' });
    desktop.advance(5_000);
    await runWrite(byHand(desktop), 'task.edit', { id: task.id, title: 'from the desktop' });
    serverMs += 5_000;
    await desktop.engine.syncNow();
    await phone.engine.syncNow();
    return { phone, desktop, task };
  }

  it('keeps the losing hand edit on the device that made it, and shows what differs', async () => {
    const { phone, desktop, task } = await editedOnBoth();

    expect(await titles(phone)).toEqual(['from the desktop']);
    expect(await phone.store.conflicts()).toMatchObject([
      {
        table: 'tasks',
        id: task.id,
        changes: [{ field: 'title', mine: 'from the phone', theirs: 'from the desktop' }],
      },
    ]);
    expect(await desktop.store.conflicts()).toEqual([]);
  });

  it('Keep this one writes it again, and it wins everywhere', async () => {
    const { phone, desktop, task } = await editedOnBoth();

    await runWrite(byHand(phone), 'conflict.keepMine', { table: 'tasks', id: task.id });
    await converge(phone, desktop);

    expect(await titles(phone)).toEqual(['from the phone']);
    expect(await titles(desktop)).toEqual(['from the phone']);
    expect(await phone.store.conflicts()).toEqual([]);
    expect(await snapshot(phone)).toEqual(await snapshot(desktop));
  });

  it('Keep the other forgets this device’s version', async () => {
    const { phone, task } = await editedOnBoth();

    await runWrite(byHand(phone), 'conflict.keepTheirs', { table: 'tasks', id: task.id });

    expect(await phone.store.conflicts()).toEqual([]);
    expect(await titles(phone)).toEqual(['from the desktop']);
  });

  it('keeps nothing when the AI, not a person, wrote the version that lost', async () => {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(phone, 'original');
    await converge(phone, desktop);
    await phone.store.write((tx) =>
      phone.store.repos.tasks.editByUser(tx, task.id, { title: 'not by hand' }),
    );
    desktop.advance(5_000);
    await runWrite(byHand(desktop), 'task.edit', { id: task.id, title: 'from the desktop' });
    serverMs += 5_000;
    await desktop.engine.syncNow();
    await phone.engine.syncNow();

    expect(await phone.store.conflicts()).toEqual([]);
  });

  it('shows nothing when both did the same thing', async () => {
    const phone = await device();
    const desktop = await device();
    const task = await addTask(phone, 'Water the plants');
    await converge(phone, desktop);
    await runWrite(byHand(phone), 'task.setDone', { id: task.id, done: true });
    desktop.advance(5_000);
    await runWrite(byHand(desktop), 'task.setDone', { id: task.id, done: true });
    serverMs += 5_000;
    await desktop.engine.syncNow();
    await phone.engine.syncNow();

    expect(await phone.store.conflicts()).toEqual([]);
  });

  it('forgets the lost version once it is edited by hand again', async () => {
    const { phone, task } = await editedOnBoth();

    await runWrite(byHand(phone), 'task.edit', { id: task.id, title: 'third try' });

    expect(await phone.store.conflicts()).toEqual([]);
  });

  describe('an entry’s words (test build 2026-11-25)', () => {
    const liveEntries = async ({ store }: Device) =>
      (
        await store.db.query.rawLogs.findMany({ where: (r, { isNull }) => isNull(r.deletedAt) })
      ).map((entry) => entry.content);

    async function entryEditedOnBoth() {
      const phone = await device();
      const desktop = await device();
      const entry = await capture(phone, 'buy bread');
      await converge(phone, desktop);
      await runWrite(byHand(phone), 'log.editContent', {
        id: entry.id,
        content: 'buy bread and eggs',
      });
      desktop.advance(5_000);
      await runWrite(byHand(desktop), 'log.editContent', {
        id: entry.id,
        content: 'buy bread and milk',
      });
      serverMs += 5_000;
      await desktop.engine.syncNow();
      await phone.engine.syncNow();
      await desktop.engine.syncNow();
      return { phone, desktop, entry };
    }

    it('shows both devices the two versions', async () => {
      const { phone, desktop, entry } = await entryEditedOnBoth();

      expect(await phone.store.conflicts()).toMatchObject([
        {
          table: 'raw_logs',
          id: entry.id,
          changes: [{ field: 'content', mine: 'buy bread and eggs', theirs: 'buy bread and milk' }],
        },
      ]);
      expect(await desktop.store.conflicts()).toMatchObject([
        {
          table: 'raw_logs',
          id: entry.id,
          changes: [{ field: 'content', mine: 'buy bread and milk', theirs: 'buy bread and eggs' }],
        },
      ]);
    });

    it('Keep this one deletes the other version everywhere, and the notice goes', async () => {
      const { phone, desktop, entry } = await entryEditedOnBoth();

      await runWrite(byHand(phone), 'conflict.keepMine', { table: 'raw_logs', id: entry.id });
      await converge(phone, desktop);

      expect(await liveEntries(phone)).toEqual(['buy bread and eggs']);
      expect(await liveEntries(desktop)).toEqual(['buy bread and eggs']);
      expect(await phone.store.conflicts()).toEqual([]);
      expect(await desktop.store.conflicts()).toEqual([]);
    });

    it('Keep the other deletes this device’s version', async () => {
      const { phone, desktop, entry } = await entryEditedOnBoth();

      await runWrite(byHand(phone), 'conflict.keepTheirs', { table: 'raw_logs', id: entry.id });
      await converge(phone, desktop);

      expect(await liveEntries(desktop)).toEqual(['buy bread and milk']);
      expect(await desktop.store.conflicts()).toEqual([]);
    });

    it('shows it when one device edited its version again before syncing', async () => {
      const phone = await device();
      const desktop = await device();
      const entry = await capture(phone, 'buy bread');
      await converge(phone, desktop);
      const first = await runWrite(byHand(phone), 'log.editContent', {
        id: entry.id,
        content: 'buy bread and eggs',
      });
      await runWrite(byHand(phone), 'log.editContent', {
        id: (first as { id: string }).id,
        content: 'buy bread, eggs and jam',
      });
      desktop.advance(5_000);
      await runWrite(byHand(desktop), 'log.editContent', {
        id: entry.id,
        content: 'buy bread and milk',
      });
      serverMs += 5_000;
      await desktop.engine.syncNow();
      await phone.engine.syncNow();
      await desktop.engine.syncNow();

      expect(await phone.store.conflicts()).toMatchObject([
        {
          id: entry.id,
          changes: [{ mine: 'buy bread, eggs and jam', theirs: 'buy bread and milk' }],
        },
      ]);
      expect(await desktop.store.conflicts()).toMatchObject([
        {
          id: entry.id,
          changes: [{ mine: 'buy bread and milk', theirs: 'buy bread, eggs and jam' }],
        },
      ]);

      await runWrite(byHand(desktop), 'conflict.keepMine', { table: 'raw_logs', id: entry.id });
      await converge(phone, desktop);
      expect(await liveEntries(phone)).toEqual(['buy bread and milk']);
      expect(await phone.store.conflicts()).toEqual([]);
    });

    it('shows nothing when one device edited the version the other had synced', async () => {
      const phone = await device();
      const desktop = await device();
      const entry = await capture(phone, 'buy bread');
      await converge(phone, desktop);
      const first = await runWrite(byHand(phone), 'log.editContent', {
        id: entry.id,
        content: 'buy bread and eggs',
      });
      await converge(phone, desktop);
      await runWrite(byHand(desktop), 'log.editContent', {
        id: (first as { id: string }).id,
        content: 'buy bread, eggs and milk',
      });
      await converge(desktop, phone);

      expect(await liveEntries(phone)).toEqual(['buy bread, eggs and milk']);
      expect(await phone.store.conflicts()).toEqual([]);
      expect(await desktop.store.conflicts()).toEqual([]);
    });
  });
});
