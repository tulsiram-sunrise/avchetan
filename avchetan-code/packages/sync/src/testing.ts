import type { ClientStore } from '@avchetan/db/sqlite';
import type { SecretStore } from '@avchetan/shared';
import { saveConnection } from './config';
import {
  decodeKey,
  encodeKey,
  HEADERS,
  hubKeyProof,
  hubSession,
  newKeyPair,
  openRequest,
  SEALED_CONTENT_TYPE,
  type SessionKeys,
  sealReply,
  toBase64Url,
} from './protocol';

/**
 * Protocol 2's hub side for tests that script the answers (ADR-0035): it proves its key to a
 * health challenge, opens sealed requests and seals its replies, like apps/server's sealed.ts.
 * The real round trip through the server is in apps/server's tests.
 */

export type OpenedRequest = {
  deviceId: string;
  /** The route under `/v2`, such as `/sync/push`. */
  route: string;
  body: unknown;
  keys: SessionKeys;
  requestId: string;
};

const encoder = new TextEncoder();

export class FakeHub {
  readonly keyPair = newKeyPair();
  readonly hubPublicKey = encodeKey(this.keyPair.publicKey);
  private readonly devices = new Map<string, Uint8Array>();

  constructor(public serverId: string) {}

  /** The hub now knows this device's key, as pairing leaves it. */
  trust(deviceId: string, publicKey: Uint8Array): void {
    this.devices.set(deviceId, publicKey);
  }

  /** The public key the hub keeps for a device. */
  keyOf(deviceId: string): Uint8Array | undefined {
    return this.devices.get(deviceId);
  }

  /** Forgets a device, as a removed one. */
  forget(deviceId: string): void {
    this.devices.delete(deviceId);
  }

  /** `/v2/health`'s fields, with the proof when the URL carries a challenge. */
  health(url: URL, fields: Record<string, unknown> = {}): Record<string, unknown> {
    const challenge = url.searchParams.get('challenge');
    const proof = challenge ? hubKeyProof(this.keyPair.secretKey, this.serverId, challenge) : null;
    return {
      status: 'ok',
      version: 'test',
      serverId: this.serverId,
      protocol: 2,
      hubPublicKey: this.hubPublicKey,
      ...(proof ? { proof } : {}),
      ...fields,
    };
  }

  /** Opens a device's sealed request; `null` when this hub can't (unknown device, forged). */
  open(url: URL, init: RequestInit | undefined): OpenedRequest | null {
    const headers = new Headers(init?.headers);
    const deviceId = headers.get(HEADERS.device) ?? '';
    const requestId = headers.get(HEADERS.requestId) ?? '';
    const claimed = url.pathname === '/v2/pair' ? headers.get(HEADERS.deviceKey) : null;
    const devicePublic = claimed ? decodeKey(claimed) : this.devices.get(deviceId);
    const keys =
      devicePublic &&
      hubSession(this.keyPair.secretKey, devicePublic, { serverId: this.serverId, deviceId });
    if (!keys) return null;
    const body = init?.body instanceof Uint8Array ? init.body : new Uint8Array();
    const opened = openRequest(
      keys,
      {
        deviceId,
        sentAt: headers.get(HEADERS.sentAt) ?? '',
        requestId,
        method: 'POST',
        path: url.pathname,
      },
      body,
    );
    if (!opened.ok) return null;
    if (claimed && devicePublic) this.devices.set(deviceId, devicePublic);
    return {
      deviceId,
      route: url.pathname.slice('/v2'.length),
      body: JSON.parse(new TextDecoder().decode(opened.value)),
      keys,
      requestId,
    };
  }

  /** A sealed answer to `request`. */
  reply(request: OpenedRequest, status: number, body: unknown): Response {
    const sealed = sealReply(
      request.keys,
      { requestId: request.requestId, index: 0, final: true, status },
      encoder.encode(JSON.stringify(body)),
    );
    return new Response(new Uint8Array(sealed), {
      status,
      headers: { 'Content-Type': SEALED_CONTENT_TYPE },
    });
  }

  /** A sealed stream of events, the last one final unless `cutShort`. */
  stream(request: OpenedRequest, events: readonly unknown[], cutShort = false): Response {
    const lines = events.map((event, index) => {
      const final = !cutShort && index === events.length - 1;
      const frame = sealReply(
        request.keys,
        { requestId: request.requestId, index, final },
        encoder.encode(JSON.stringify(event)),
      );
      return `data: ${toBase64Url(frame)}\n\n`;
    });
    return new Response(lines.join(''), { headers: { 'Content-Type': 'text/event-stream' } });
  }
}

/** A plain JSON answer: refusals before a session (401, 426, 429), and health. */
export const plainJson = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Pairs a test device with `hub` without going through `/v2/pair`. */
export async function pairTestDevice(
  store: ClientStore,
  secrets: Pick<SecretStore, 'set' | 'delete'>,
  hub: FakeHub,
  options: { urls: readonly string[]; trustLocalNetwork?: boolean },
): Promise<void> {
  const keyPair = newKeyPair();
  hub.trust(store.deviceId, keyPair.publicKey);
  await saveConnection(store, secrets, {
    urls: options.urls,
    trustLocalNetwork: options.trustLocalNetwork ?? false,
    serverId: hub.serverId,
    hubPublicKey: hub.hubPublicKey,
    deviceSecretKey: keyPair.secretKey,
  });
}
