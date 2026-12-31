import { openTestStore } from '@avchetan/db/testing';
import { NativeError } from '@avchetan/shared';
import { ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import { saveConnection } from '@avchetan/sync';
import { newKeyPair } from '@avchetan/sync/protocol';
import { FakeHub, plainJson } from '@avchetan/sync/testing';
import { describe, expect, it, vi } from 'vitest';
import type { HubStatus } from '../native/hub';
import {
  loadNearby,
  NEARBY_RETRY_MS,
  NEARBY_SETTLE_MS,
  type NearbyDeps,
  saveNearby,
  showToPhone,
  startNearby,
} from './nearby';

const HOME = 'http://192.168.1.20:8787';
const OFFICE = 'http://10.0.0.5:8787';

/** This PC paired with the hub it runs, which says it is at `where.urls`. */
async function setup() {
  const { store } = await openTestStore();
  const secrets = new MemorySecretStore();
  const server = new FakeHub('0192a000-0000-7000-8000-00000000aaaa');
  const device = newKeyPair();
  server.trust(store.deviceId, device.publicKey);
  await saveConnection(store, secrets, {
    urls: ['http://127.0.0.1:8787'],
    trustLocalNetwork: false,
    serverId: server.serverId,
    hubPublicKey: server.hubPublicKey,
    deviceSecretKey: device.secretKey,
  });
  const where: { urls: string[]; phase: HubStatus['phase'] } = { urls: [HOME], phase: 'running' };
  const fetch: NearbyDeps['fetch'] = async (input, init) => {
    const url = new URL(String(input));
    if (url.pathname === '/v2/health') return plainJson(200, server.health(url));
    const opened = server.open(url, init);
    if (!opened) throw new TypeError('fetch failed');
    const reply = { serverId: server.serverId, urls: where.urls, recoveryRecipient: null };
    return server.reply(opened, 200, reply);
  };
  const status = async (): Promise<HubStatus> => ({
    phase: where.phase,
    config: {
      enabled: where.phase !== 'off',
      port: 8787,
      extraction: null,
      analysis: null,
      embedding: null,
    },
    dataFolder: '',
    hasData: true,
    restarts: 0,
    error: null,
    data: null,
    logs: [],
  });
  const show = vi.fn(async (_payloads: readonly Uint8Array[]) => undefined);
  const stop = vi.fn(async () => undefined);
  const deps = { store, secrets, fetch, hub: { status }, nearby: { show, stop } };
  const scheduler = new ManualScheduler();
  /** Lets the time pass and what it started finish. */
  const pass = async (ms: number) => {
    scheduler.advance(ms);
    await new Promise((resolve) => setTimeout(resolve, 60));
  };
  return { deps, where, show, stop, scheduler, pass };
}

describe('showing this PC to phones', () => {
  it('is off until turned on, and turning it off ends a broadcast', async () => {
    const { deps, show, stop, scheduler, pass } = await setup();
    expect(await loadNearby(deps.store)).toBe(false);
    startNearby(deps, scheduler);
    await pass(NEARBY_RETRY_MS);
    expect(show).not.toHaveBeenCalled();
    expect(scheduler.pending).toBe(0);

    await saveNearby(deps, true);
    expect(stop).not.toHaveBeenCalled();
    await saveNearby(deps, false);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('shows it once the hub runs, then only at a new address', async () => {
    const { deps, where, show, scheduler, pass } = await setup();
    await saveNearby(deps, true);
    where.phase = 'starting';
    const showing = startNearby(deps, scheduler);
    await pass(0);
    expect(show).not.toHaveBeenCalled();

    where.phase = 'running';
    await pass(NEARBY_RETRY_MS);
    expect(show).toHaveBeenCalledTimes(1);
    expect(scheduler.pending).toBe(0);

    // Windows says so several times; the address is the same.
    showing.networkChanged();
    showing.networkChanged();
    expect(scheduler.pending).toBe(1);
    await pass(NEARBY_SETTLE_MS);
    expect(show).toHaveBeenCalledTimes(1);

    where.urls = [OFFICE];
    showing.networkChanged();
    await pass(NEARBY_SETTLE_MS);
    expect(show).toHaveBeenCalledTimes(2);
  });

  it('does nothing for a hub that is off, and doesn’t wait for Bluetooth', async () => {
    const off = await setup();
    await saveNearby(off.deps, true);
    off.where.phase = 'off';
    startNearby(off.deps, off.scheduler);
    await off.pass(0);
    expect(off.scheduler.pending).toBe(0);

    const { deps, show, scheduler, pass } = await setup();
    await saveNearby(deps, true);
    show.mockRejectedValue(new NativeError('bluetooth_off', 'x'));
    startNearby(deps, scheduler);
    await pass(0);
    expect(show).toHaveBeenCalledOnce();
    expect(scheduler.pending).toBe(0);
  });

  it('the button shows it again, or says there is no address', async () => {
    const { deps, where, show } = await setup();
    await showToPhone(deps);
    await showToPhone(deps);
    expect(show).toHaveBeenCalledTimes(2);
    where.urls = ['http://100.95.1.2:8787'];
    await expect(showToPhone(deps)).rejects.toMatchObject({ code: 'no_local_address' });
  });
});
