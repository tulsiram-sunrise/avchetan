import type { DevicePlatform } from '@avchetan/db';
import { devices } from '@avchetan/db/pg';
import type { ClientStore } from '@avchetan/db/sqlite';
import type { HttpFetch, SecretStore } from '@avchetan/shared';
import { saveConnection } from '@avchetan/sync';
import {
  decodeKey,
  deviceSession,
  encodeKey,
  HEADERS,
  hubSession,
  type KeyPair,
  newKeyPair,
  openRequest,
  openSealedReply,
  type RequestMeta,
  readSealedEvents,
  type SessionKeys,
  sealedHeaders,
  sealRequest,
} from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import type { ServerDb } from './db/client';

/**
 * Tests only: devices paired with a test hub, without a pairing code each time. Pairing itself
 * (codes, the setup secret) is tested in device-keys.test.ts and two-devices.test.ts.
 */

/** The setup secret the test hubs are made with (`loadServerIdentity(db, SETUP_SECRET)`). */
export const SETUP_SECRET = 'test-token-that-is-long-enough-to-pass-32';

type Hub = { db: ServerDb; serverId: string; hubKey: KeyPair };

/** Writes a paired device straight into the hub's `devices` table, as `/v2/pair` would. */
export async function trustDevice(
  db: ServerDb,
  device: { id: string; publicKey: Uint8Array; platform?: DevicePlatform; name?: string },
  at = '2026-10-26T10:00:00.000Z',
): Promise<void> {
  await db.insert(devices).values({
    id: device.id,
    name: device.name ?? 'Test',
    platform: device.platform ?? 'windows',
    extractionMode: 'self',
    publicKey: encodeKey(device.publicKey),
    createdAt: at,
    lastSeenAt: at,
  });
}

/** Pairs an app's store with the test hub: its key in `secrets`, the hub keeping the public half. */
export async function pairStore(
  hub: Hub,
  store: ClientStore,
  secrets: Pick<SecretStore, 'set' | 'delete'>,
  options: { urls: readonly string[]; platform?: DevicePlatform; name?: string },
): Promise<void> {
  const keyPair = newKeyPair();
  await trustDevice(hub.db, {
    id: store.deviceId,
    publicKey: keyPair.publicKey,
    ...(options.platform ? { platform: options.platform } : {}),
    ...(options.name ? { name: options.name } : {}),
  });
  await saveConnection(store, secrets, {
    urls: options.urls,
    trustLocalNetwork: false,
    serverId: hub.serverId,
    hubPublicKey: encodeKey(hub.hubKey.publicKey),
    deviceSecretKey: keyPair.secretKey,
  });
}

export type RawReply = { status: number; body: unknown; response: Response };

export type RawOptions = {
  sentAt?: string;
  requestId?: string;
  /** Changes the sealed bytes before they are sent (a byte flipped on the way). */
  tamper?: (sealed: Uint8Array) => Uint8Array;
  /** Changes the headers after sealing. */
  headers?: Record<string, string>;
  /** Sends the request, sealed for its own route, to this one instead. */
  sendTo?: string;
};

/**
 * A device that sends sealed requests by hand, to test the hub's answers to bodies the app
 * would never send. `post` opens the reply as the app does.
 */
export class RawDevice {
  readonly keys: SessionKeys;

  constructor(
    private readonly fetch: HttpFetch,
    readonly id: string,
    readonly keyPair: KeyPair,
    hub: Pick<Hub, 'serverId' | 'hubKey'>,
    private readonly now: () => string,
  ) {
    const keys = deviceSession(keyPair.secretKey, hub.hubKey.publicKey, {
      serverId: hub.serverId,
      deviceId: id,
    });
    if (!keys) throw new Error('unusable test key');
    this.keys = keys;
  }

  /** A device the hub knows, on `platform`. */
  static async paired(
    hub: Hub,
    fetch: HttpFetch,
    options: { id?: string; platform?: DevicePlatform; now: () => string },
  ): Promise<RawDevice> {
    const device = new RawDevice(
      fetch,
      options.id ?? crypto.randomUUID(),
      newKeyPair(),
      hub,
      options.now,
    );
    await trustDevice(hub.db, {
      id: device.id,
      publicKey: device.keyPair.publicKey,
      ...(options.platform ? { platform: options.platform } : {}),
    });
    return device;
  }

  /** A sealed stream's events (Ask), opened as the app does. */
  async stream(route: string, body: unknown): Promise<unknown[]> {
    const requestId = crypto.randomUUID();
    const { response } = await this.send(route, body, { requestId });
    if (!response.body) throw new Error('no stream');
    const events: unknown[] = [];
    for await (const event of readSealedEvents(response.body, this.keys, requestId)) {
      events.push(event);
    }
    return events;
  }

  async post(route: string, body: unknown, options: RawOptions = {}): Promise<RawReply> {
    const { response, requestId } = await this.send(route, body, options);
    const reply = await openSealedReply(response.clone(), this.keys, requestId);
    return { status: reply.status, body: reply.body, response };
  }

  private async send(route: string, body: unknown, options: RawOptions) {
    const path = `/v2${route}`;
    const meta: RequestMeta = {
      deviceId: this.id,
      sentAt: options.sentAt ?? this.now(),
      requestId: options.requestId ?? crypto.randomUUID(),
      method: 'POST',
      path,
    };
    let sealed = sealRequest(this.keys, meta, new TextEncoder().encode(JSON.stringify(body)));
    if (options.tamper) sealed = options.tamper(sealed);
    const target = options.sendTo ? `/v2${options.sendTo}` : path;
    const response = await this.fetch(`https://hub.test${target}`, {
      method: 'POST',
      headers: { ...sealedHeaders(meta), ...options.headers },
      body: new Uint8Array(sealed),
    });
    return { response, requestId: meta.requestId };
  }
}

/** Opens a device's sealed request as the hub does, to see what an app sent. */
export async function openSealedBody(
  hub: Hub,
  url: URL,
  init: RequestInit | undefined,
): Promise<unknown> {
  const headers = new Headers(init?.headers);
  const deviceId = headers.get(HEADERS.device) ?? '';
  const [row] = await hub.db
    .select({ publicKey: devices.publicKey })
    .from(devices)
    .where(eq(devices.id, deviceId));
  const devicePublic = decodeKey(row?.publicKey ?? '');
  const keys =
    devicePublic &&
    hubSession(hub.hubKey.secretKey, devicePublic, { serverId: hub.serverId, deviceId });
  if (!keys) throw new Error('not a paired device');
  const opened = openRequest(
    keys,
    {
      deviceId,
      sentAt: headers.get(HEADERS.sentAt) ?? '',
      requestId: headers.get(HEADERS.requestId) ?? '',
      method: 'POST',
      path: url.pathname,
    },
    init?.body as Uint8Array,
  );
  if (!opened.ok) throw new Error(`not sealed for this hub: ${opened.error}`);
  return JSON.parse(new TextDecoder().decode(opened.value));
}
