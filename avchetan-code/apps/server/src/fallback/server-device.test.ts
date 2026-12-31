import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ExtractionResult, ModelConfig } from '@avchetan/core';
import type { ExtractionMode } from '@avchetan/db';
import { rawLogs } from '@avchetan/db/pg';
import { type ClientStore, rawLogs as clientRawLogs } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock, derivedId, type HttpFetch } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import { createSyncEngine, loadSyncStatus } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import type { LanguageModel } from 'ai';
import { MockLanguageModelV4 } from 'ai/test';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app';
import { loadServerIdentity, type ServerIdentity } from '../auth';
import type { ServerDatabase } from '../db/client';
import { openTestDatabase } from '../db/testing';
import { socketAddress } from '../socket-address';
import { pairStore, SETUP_SECRET } from '../test-devices';
import { openServerDevice, type ServerDevice } from './server-device';

const hubKey = newKeyPair();
const URL = 'https://hub.test';
const START = '2026-10-26T10:00:00.000Z';
const groq: ModelConfig = { provider: 'groq', model: 'test-model' };
const ollama: ModelConfig = { provider: 'ollama', model: 'local-model' };

const RESULT: ExtractionResult = {
  activities: [
    {
      category: 'workout',
      title: 'Morning run',
      notes: null,
      metrics: [{ key: 'distance_km', value: '5' }],
      exercises: [],
      loggedDate: '2026-10-26',
      occurredAt: null,
      sleep: null,
      project: null,
      inferredTags: [],
    },
  ],
  tasks: [],
  newCategory: null,
  logTags: [],
  entities: [],
  choresDone: [],
  skip: null,
};

const doGenerate = vi.fn<MockLanguageModelV4['doGenerate']>();
let database: ServerDatabase;
let identity: ServerIdentity;
let serverFetch: HttpFetch;
let serverMs: number;
let devices: ServerDevice[];

beforeEach(async () => {
  doGenerate.mockReset();
  doGenerate.mockResolvedValue({
    content: [{ type: 'text', text: JSON.stringify(RESULT) }],
    finishReason: { unified: 'stop', raw: undefined },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
      outputTokens: { total: 1, text: 1, reasoning: undefined },
    },
    warnings: [],
  });
  devices = [];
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
    // The real lookup, so a request with no socket (this device's) is covered.
    clientAddress: socketAddress,
  });
  serverFetch = (input, init) => Promise.resolve(app.fetch(new Request(input, init)));
});

afterEach(async () => {
  for (const each of devices) await each.stop();
  await database.close();
});

async function serverDevice(
  graceMinutes = 15,
  models: ModelConfig[] = [groq],
  copy: { file?: string; dataEpoch?: string } = {},
) {
  const device = await openServerDevice({
    ...copy,
    fetch: serverFetch,
    db: database.db,
    serverId: identity.serverId,
    hubPublicKey: hubKey.publicKey,
    models,
    graceMinutes,
    llm: {
      resolveModel: async (config): Promise<LanguageModel> =>
        new MockLanguageModelV4({ modelId: config.model, doGenerate }),
      recordRun: async () => {},
    },
    scheduler: new ManualScheduler(),
    wallClock: () => serverMs,
  });
  devices.push(device);
  return device;
}

async function phone(extractionMode: ExtractionMode | (() => ExtractionMode)) {
  const modeNow = typeof extractionMode === 'function' ? extractionMode : () => extractionMode;
  const { store } = await openTestStore({ start: START, newId: () => crypto.randomUUID() });
  const secrets = new MemorySecretStore();
  await pairStore({ db: database.db, serverId: identity.serverId, hubKey }, store, secrets, {
    urls: [URL],
  });
  const engine = createSyncEngine({
    store,
    fetch: serverFetch,
    secrets,
    network: new FakeNetworkMonitor(),
    scheduler: new ManualScheduler(),
    device: async () => ({ name: 'Phone', platform: 'android', extractionMode: modeNow() }),
  });
  return { store, engine };
}

const capture = (
  store: ClientStore,
  content: string,
  privacy: 'normal' | 'local_only' = 'normal',
) =>
  store.write((tx) =>
    store.repos.rawLogs.capture(tx, { content, source: 'mobile_text', capturedTz: 'UTC', privacy }),
  );

/** One pass of the server device: pull, organize what it may, push the results. */
async function organize(device: ServerDevice) {
  await device.engine.syncNow();
  await device.processor.wake();
  await device.engine.syncNow();
}

const statusOnServer = async (id: string) =>
  (await database.db.select({ status: rawLogs.status }).from(rawLogs).where(eq(rawLogs.id, id)))[0]
    ?.status;

describe('the server device', () => {
  it('organizes an entry from a phone that delegates at once, and the phone gets the result', async () => {
    const device = await serverDevice();
    const { store, engine } = await phone('delegate');
    const log = await capture(store, 'Ran 5 km this morning');
    await engine.syncNow();

    await organize(device);
    await engine.syncNow();

    const onPhone = await store.db.query.rawLogs.findFirst({
      where: (r, { eq }) => eq(r.id, log.id),
    });
    expect(onPhone).toMatchObject({ status: 'processed', processedBy: device.store.deviceId });
    const activities = await store.db.query.activities.findMany();
    expect(activities.map((activity) => activity.title)).toEqual(['Morning run']);
    expect(doGenerate).toHaveBeenCalledOnce();
  });

  it('leaves an entry from a device that organizes its own alone during the grace period', async () => {
    const device = await serverDevice(15);
    const { store, engine } = await phone('self');
    const log = await capture(store, 'Ran 5 km this morning');
    await engine.syncNow();

    await organize(device);

    expect(doGenerate).not.toHaveBeenCalled();
    expect(await statusOnServer(log.id)).toBe('pending_llm');
  });

  it('takes an entry once the grace period is over', async () => {
    const device = await serverDevice(0);
    const { store, engine } = await phone('self');
    const log = await capture(store, 'Ran 5 km this morning');
    await engine.syncNow();

    await organize(device);

    expect(await statusOnServer(log.id)).toBe('processed');
  });

  it('never sends a private entry to a cloud model', async () => {
    const device = await serverDevice(0, [groq]);
    const { store, engine } = await phone('delegate');
    const log = await capture(store, 'Slept badly', 'local_only');
    await engine.syncNow();

    await organize(device);

    expect(doGenerate).not.toHaveBeenCalled();
    expect(await statusOnServer(log.id)).toBe('pending_llm');
  });

  it('organizes a private entry with a model on the same machine', async () => {
    const device = await serverDevice(0, [ollama]);
    const { store, engine } = await phone('delegate');
    const log = await capture(store, 'Slept badly', 'local_only');
    await engine.syncNow();

    await organize(device);

    expect(await statusOnServer(log.id)).toBe('processed');
  });

  it('takes a waiting entry at once after its phone switches to the hub', async () => {
    const device = await serverDevice(15);
    let mode: ExtractionMode = 'self';
    const { store, engine } = await phone(() => mode);
    const log = await capture(store, 'Ran 5 km this morning');
    await engine.syncNow();
    await organize(device);
    expect(await statusOnServer(log.id)).toBe('pending_llm');

    mode = 'delegate';
    await engine.syncNow();
    await organize(device);

    expect(await statusOnServer(log.id)).toBe('processed');
  });

  it('is the same device after a restart, and is not rate limited', async () => {
    const first = await serverDevice();
    await first.stop();
    const second = await serverDevice();
    expect(first.store.deviceId).toBe(derivedId('server-device', identity.serverId));
    expect(second.store.deviceId).toBe(first.store.deviceId);

    // A restart makes a new key, which the hub keeps instead of the old one.
    await first.engine.syncNow();
    expect((await loadSyncStatus(first.store)).state).toBe('unauthorized');
    // Another device gets 60 requests a minute; the server's own has no limit.
    for (let i = 0; i < 65; i += 1) await second.engine.syncNow();
    expect((await loadSyncStatus(second.store)).state).toBe('synced');
  });

  it("gives a PC entry its window rule's project when the hub organizes it", async () => {
    const device = await serverDevice();
    const { store, engine } = await phone('delegate');
    const project = await store.write((tx) =>
      store.repos.projects.create(tx, { name: 'Engineering' }),
    );
    // As the dock saves it: the rule was matched at capture (window-context.md#rules).
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Ran 5 km this morning',
        source: 'desktop_text',
        capturedTz: 'UTC',
        context: {
          app: 'Code.exe',
          app_name: 'Visual Studio Code',
          rule_matches: [{ rule_id: 'rule-1', project_id: project.id, tag_paths: [] }],
        },
      }),
    );
    await engine.syncNow();

    await organize(device);
    await engine.syncNow();

    const activities = await store.db.query.activities.findMany({
      where: (a, { eq }) => eq(a.rawLogId, log.id),
    });
    // The model said no project; the rule decides.
    expect(activities.map((activity) => activity.projectId)).toEqual([project.id]);
  });
});

describe('server device: its copy on disk (v0.7.0 Day 2)', () => {
  let folder: string;
  let file: string;
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), 'avchetan-server-device-'));
    file = join(folder, 'server-device.db');
  });
  afterEach(async () => {
    for (const each of devices.splice(0)) await each.stop();
    rmSync(folder, { recursive: true, force: true });
  });

  async function restart(device: ServerDevice, dataEpoch = identity.dataEpoch) {
    await device.stop();
    devices.splice(devices.indexOf(device), 1);
    return serverDevice(15, [groq], { file, dataEpoch });
  }
  const entries = async (device: ServerDevice) => device.store.db.$count(clientRawLogs);
  const cursor = async (device: ServerDevice) =>
    Number((await device.store.sync.getState('pull_cursor')) || 0);

  it('keeps its copy and its cursor across a restart, so it starts where it stopped', async () => {
    const { store, engine } = await phone('self');
    await capture(store, 'ran 5k');
    await engine.syncNow();
    const first = await serverDevice(15, [groq], { file, dataEpoch: identity.dataEpoch });
    await first.engine.syncNow();
    const pulledTo = await cursor(first);
    expect(pulledTo).toBeGreaterThan(0);

    const again = await restart(first);

    expect(await entries(again)).toBe(1);
    expect(await cursor(again)).toBe(pulledTo);
    await capture(store, 'slept 7 hours');
    await engine.syncNow();
    await again.engine.syncNow();
    expect(await entries(again)).toBe(2);
  });

  it("starts again when the hub's data was restored or moved in (a new data epoch)", async () => {
    const { store, engine } = await phone('self');
    await capture(store, 'ran 5k');
    await engine.syncNow();
    const first = await serverDevice(15, [groq], { file, dataEpoch: identity.dataEpoch });
    await first.engine.syncNow();

    const again = await restart(first, 'another-epoch');

    expect(await entries(again)).toBe(0);
    expect(await cursor(again)).toBe(0);
  });

  it('sets an unreadable file aside and pulls everything again', async () => {
    writeFileSync(file, 'not a database, just some bytes that are long enough to look like one');
    const { store, engine } = await phone('self');
    await capture(store, 'ran 5k');
    await engine.syncNow();

    const device = await serverDevice(15, [groq], { file, dataEpoch: identity.dataEpoch });
    await device.engine.syncNow();

    expect(existsSync(`${file}.broken`)).toBe(true);
    expect(await entries(device)).toBe(1);
  });

  it('keeps nothing on disk without a file', async () => {
    const device = await serverDevice();
    await device.engine.syncNow();
    expect(existsSync(file)).toBe(false);
  });
});
