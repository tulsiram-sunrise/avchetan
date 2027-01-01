import {
  loadAnalysisMode,
  loadExtractionMode,
  loadExtractionSettings,
  MODEL_PRESETS,
  type ModelPreset,
  saveExtractionMode,
  saveSlotModel,
} from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import type { HttpFetch } from '@avchetan/shared';
import { MemorySecretStore } from '@avchetan/shared/testing';
import {
  isPaired,
  loadRecoveryKey,
  loadRecoveryState,
  loadServerUrls,
  type RecoveryKey,
  recoveryRecipientOf,
  saveServerUrls,
} from '@avchetan/sync';
import { FakeHub, type OpenedRequest, plainJson } from '@avchetan/sync/testing';
import { describe, expect, it, vi } from 'vitest';
import type { Hub, HubConfig, HubStatus } from '../native/hub';
import {
  changeHubPort,
  HUB_TOKEN_SECRET,
  hubModels,
  pairOwnHubIfNeeded,
  presetOf,
  syncsWithOwnHub,
  turnOffHub,
  turnOnHub,
} from './hub';

const preset: ModelPreset = {
  id: 'ollama-small',
  label: 'Ollama',
  provider: 'ollama',
  extractionModel: 'extract-model',
  analysisModel: 'answer-model',
  embeddingModel: 'search-model',
};

function fakeHub() {
  let config: HubConfig = {
    enabled: false,
    port: 8787,
    extraction: null,
    analysis: null,
    embedding: null,
  };
  const status = (): HubStatus => ({
    phase: config.enabled ? 'starting' : 'off',
    config,
    dataFolder: 'C:\\hub\\pglite-data',
    hasData: false,
    restarts: 0,
    error: null,
    data: null,
    logs: [],
  });
  const hub = {
    status: vi.fn(async () => status()),
    configure: vi.fn(async (next: HubConfig) => {
      config = next;
      return status();
    }),
    importData: vi.fn(async () => status()),
    unlock: vi.fn(async () => status()),
    listOldData: vi.fn(async () => []),
    deleteOldData: vi.fn(async () => null),
    listBackups: vi.fn(async () => []),
    restore: vi.fn(async () => status()),
    openFolder: vi.fn(async () => null),
    freePort: vi.fn(async (from: number) => from + 1),
  };
  return hub satisfies Hub;
}

/** The hub process on this PC: it answers health and pairing at 127.0.0.1 only. */
function ownHub() {
  const server = new FakeHub('0192a000-0000-7000-8000-00000000aaaa');
  const paired: OpenedRequest[] = [];
  const recovery: { recipient: string | null } = { recipient: null };
  const fetch: HttpFetch = async (input, init) => {
    const url = new URL(String(input));
    if (url.hostname !== '127.0.0.1') throw new TypeError('fetch failed');
    if (url.pathname === '/v2/health') return plainJson(200, server.health(url));
    const opened = server.open(url, init);
    if (!opened)
      return plainJson(401, { error: { code: 'unauthorized', message: 'x', requestId: 'r' } });
    if (opened.route === '/recovery-recipient') {
      recovery.recipient ??= (opened.body as { recipient: string }).recipient;
      return server.reply(opened, 200, { recipient: recovery.recipient });
    }
    paired.push(opened);
    return server.reply(opened, 200, {
      deviceId: opened.deviceId,
      serverTime: '2026-10-26T10:00:00.000Z',
      recoveryRecipient: recovery.recipient,
    });
  };
  return { fetch, paired, recovery };
}

describe('turnOnHub', () => {
  it('lets the hub organize and answer for a PC with no model of its own', async () => {
    const { store } = await openTestStore();

    await turnOnHub(
      { hub: fakeHub(), secrets: new MemorySecretStore(), store, fetch: ownHub().fetch },
      { preset },
    );

    expect(await loadExtractionMode(store)).toBe('delegate');
    expect(await loadAnalysisMode(store)).toBe('hub');
  });

  it("organizes with this PC's own model once switched back to This PC", async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    await turnOnHub({ hub: fakeHub(), secrets, store, fetch: ownHub().fetch }, { preset });
    const config = { provider: 'ollama', model: 'own-model' } as const;
    await saveSlotModel(store, secrets, 'extraction', { config, apiKey: '' });

    // Saving a model alone leaves the hub organizing (the choice is explicit)…
    expect((await loadExtractionSettings(store)).models).toEqual([]);
    // …until This PC is chosen.
    await saveExtractionMode(store, 'self');
    expect((await loadExtractionSettings(store)).models).toEqual([config]);
  });

  it('keeps the model a user chose for this PC', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const config = { provider: 'ollama', model: 'own-model' } as const;
    await saveSlotModel(store, secrets, 'extraction', { config, apiKey: '' });

    await turnOnHub({ hub: fakeHub(), secrets, store, fetch: ownHub().fetch }, { preset });

    expect(await loadExtractionMode(store)).toBe('self');
    expect(await loadAnalysisMode(store)).toBe('self');
  });

  it('moves another hub’s data in, and pairs this PC with it', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();

    await turnOnHub(
      { hub, secrets, store, fetch: ownHub().fetch },
      { preset, importFrom: { folder: 'D:\\old\\pglite-data', recoveryKey: '' } },
    );

    expect(hub.importData).toHaveBeenCalledWith('D:\\old\\pglite-data', null);
    expect(await isPaired(store, secrets)).toBe(true);
    expect(await loadServerUrls(store)).toEqual(['http://127.0.0.1:8787']);
    expect(hub.configure).toHaveBeenCalledWith({
      enabled: true,
      port: 8787,
      extraction: { provider: 'ollama', model: 'extract-model' },
      analysis: { provider: 'ollama', model: 'answer-model' },
      embedding: { provider: 'ollama', model: 'search-model' },
    });
  });

  it('pairs this PC with the setup secret it gives the hub, sent to that hub only', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const own = ownHub();

    await turnOnHub({ hub: fakeHub(), secrets, store, fetch: own.fetch }, { preset });

    const secret = await secrets.get(HUB_TOKEN_SECRET);
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(own.paired.map((request) => request.body)).toEqual([
      expect.objectContaining({
        platform: 'windows',
        credential: { kind: 'setup_secret', secret },
      }),
    ]);
  });

  it('gives the hub a new setup secret each time, so an old pairing code can’t pair anything', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    await secrets.set(HUB_TOKEN_SECRET, 'existing-hub-token');

    await turnOnHub({ hub: fakeHub(), secrets, store, fetch: ownHub().fetch }, { preset });

    expect(await secrets.get(HUB_TOKEN_SECRET)).not.toBe('existing-hub-token');
  });

  it('waits as long as the hub encrypts its data, but not for one that gave up', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    const own = ownHub();
    const during = { ...(await hub.status()), phase: 'starting', data: { kind: 'encrypting' } };
    hub.status.mockResolvedValue(during as HubStatus);
    // Half a second each: longer than the wait for any other start.
    let looks = 0;
    const fetch: HttpFetch = async (input, init) => {
      looks += 1;
      if (looks <= 500) throw new TypeError('fetch failed');
      return own.fetch(input, init);
    };
    const sleep = async () => {};
    await turnOnHub({ hub, secrets, store, fetch, sleep }, { preset });
    expect(await isPaired(store, secrets)).toBe(true);

    const failed = { ...during, phase: 'failed', error: 'hub_data_needs_recovery_key', data: null };
    hub.status.mockResolvedValue(failed as HubStatus);
    looks = 0;
    await expect(turnOnHub({ hub, secrets, store, fetch, sleep }, { preset })).rejects.toThrow(
      expect.objectContaining({ code: 'hub_data_needs_recovery_key' }),
    );
    expect(looks).toBe(1);
  });

  it("doesn't change any token or setting when moving data in fails", async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    hub.importData.mockRejectedValueOnce(new Error('hub_import_not_hub_data'));

    await expect(
      turnOnHub(
        { hub, secrets, store, fetch: ownHub().fetch },
        { preset, importFrom: { folder: 'D:\\Documents', recoveryKey: '' } },
      ),
    ).rejects.toThrow('hub_import_not_hub_data');

    expect(await secrets.get(HUB_TOKEN_SECRET)).toBeNull();
    expect(hub.configure).not.toHaveBeenCalled();
    expect(await loadServerUrls(store)).toEqual([]);
  });
});

describe('pairOwnHubIfNeeded', () => {
  it('pairs a PC that synced with its own hub before v0.6.0, restarting the hub once', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    await hub.configure({ ...(await hub.status()).config, enabled: true });
    await saveServerUrls(store, ['http://127.0.0.1:8787'], false);
    hub.configure.mockClear();

    const paired = await pairOwnHubIfNeeded({ hub, secrets, store, fetch: ownHub().fetch });

    expect(paired).toBe(true);
    expect(await isPaired(store, secrets)).toBe(true);
    expect(hub.configure).toHaveBeenCalledTimes(1);
    expect(await pairOwnHubIfNeeded({ hub, secrets, store, fetch: ownHub().fetch })).toBe(false);
  });

  it('pairs again a PC another PC removed from the hub it runs', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    await hub.configure({ ...(await hub.status()).config, enabled: true });
    await saveServerUrls(store, ['http://127.0.0.1:8787'], false);
    const deps = { hub, secrets, store, fetch: ownHub().fetch };
    await pairOwnHubIfNeeded(deps);
    const removed = {
      state: 'unauthorized',
      clockSkew: false,
      stuck: 0,
      errorCode: 'device_removed',
    };
    await store.sync.setState('status', JSON.stringify(removed));

    expect(await pairOwnHubIfNeeded(deps)).toBe(true);
  });

  it('leaves a PC that syncs with another server alone', async () => {
    const { store } = await openTestStore();
    const hub = fakeHub();
    await hub.configure({ ...(await hub.status()).config, enabled: true });
    await saveServerUrls(store, ['https://cloud.example.org'], false);
    const deps = { hub, secrets: new MemorySecretStore(), store, fetch: ownHub().fetch };

    expect(await pairOwnHubIfNeeded(deps)).toBe(false);
  });
});

describe('the recovery key on the PC that runs the hub (ADR-0036)', () => {
  it('is made when this PC pairs with its own hub, set on the hub, and shown once', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const own = ownHub();

    await turnOnHub({ hub: fakeHub(), secrets, store, fetch: own.fetch }, { preset });

    const key = await loadRecoveryKey(secrets);
    expect(own.recovery.recipient).toBe(recoveryRecipientOf(key as RecoveryKey));
    expect(await loadRecoveryState({ store, secrets })).toBe('show_once');
  });
});

describe('syncsWithOwnHub', () => {
  it('is true only when the hub is on and is the one server this PC syncs with', async () => {
    const hub = fakeHub();
    const off = await hub.status();
    expect(syncsWithOwnHub(off, ['http://127.0.0.1:8787'])).toBe(false);
    const on = await hub.configure({ ...off.config, enabled: true });
    expect(syncsWithOwnHub(on, ['http://127.0.0.1:8787'])).toBe(true);
    expect(syncsWithOwnHub(on, ['https://avchetan.example.org'])).toBe(false);
    expect(syncsWithOwnHub(on, ['http://127.0.0.1:8787', 'http://100.64.0.1:8787'])).toBe(false);
  });
});

describe('changeHubPort', () => {
  it("moves the hub and this PC's own connection to the new port", async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    await turnOnHub({ hub, secrets, store, fetch: ownHub().fetch }, { preset });

    const status = await changeHubPort({ hub, store }, 8790);

    expect(status.config.port).toBe(8790);
    expect(status.config.enabled).toBe(true);
    expect(await loadServerUrls(store)).toEqual(['http://127.0.0.1:8790']);
    // The same hub with the same key: still paired.
    expect(await isPaired(store, secrets)).toBe(true);
  });

  it('keeps the chosen port when the hub is turned on again', async () => {
    const { store } = await openTestStore();
    const secrets = new MemorySecretStore();
    const hub = fakeHub();
    await changeHubPort({ hub, store }, 8790);

    const status = await turnOnHub({ hub, secrets, store, fetch: ownHub().fetch }, { preset });

    expect(status.config.port).toBe(8790);
    expect(await loadServerUrls(store)).toEqual(['http://127.0.0.1:8790']);
  });

  it('leaves a connection to another server alone', async () => {
    const { store } = await openTestStore();
    await saveServerUrls(store, ['https://cloud.example.org'], false);

    await changeHubPort({ hub: fakeHub(), store }, 8790);

    expect(await loadServerUrls(store)).toEqual(['https://cloud.example.org']);
  });

  it('refuses a port below 1024', async () => {
    const { store } = await openTestStore();

    await expect(changeHubPort({ hub: fakeHub(), store }, 80)).rejects.toMatchObject({
      code: 'invalid_port',
    });
  });
});

describe('turnOffHub', () => {
  it('keeps the hub settings but turns it off', async () => {
    const { store } = await openTestStore();
    const hub = fakeHub();
    await turnOnHub(
      { hub, secrets: new MemorySecretStore(), store, fetch: ownHub().fetch },
      { preset },
    );

    const status = await turnOffHub(hub);

    expect(status.phase).toBe('off');
    expect(status.config.extraction).toEqual({ provider: 'ollama', model: 'extract-model' });
  });
});

describe('presetOf', () => {
  it('finds the set a hub ran with, and none for a new hub', () => {
    for (const preset of MODEL_PRESETS) {
      const config = { enabled: false, port: 8787, ...hubModels(preset) } as HubConfig;
      const found = presetOf(config);
      expect(found && hubModels(found)).toEqual(hubModels(preset));
    }
    expect(presetOf({ enabled: false, port: 8787 } as HubConfig)).toBeUndefined();
  });
});
