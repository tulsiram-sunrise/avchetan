import type { ClientStore } from '@avchetan/db/sqlite';
import { type HttpFetch, ipv4Parts, isPrivateNetwork, type SecretStore } from '@avchetan/shared';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { loadCredentials } from './config';
import { connectHub } from './find-server';

/**
 * What the PC says over Bluetooth so a phone finds it (docs/product/screen-time-goals.md §4):
 * 15 bytes of manufacturer data, `version · tag · IPv4 address · port`. The tag lets a paired
 * phone pick out its own hub and changes every 15 minutes, so the PC can't be followed by it. It
 * proves nothing: a phone uses the address only after the hub proves its key there (ADR-0035).
 */

/** The Bluetooth company ID for data that belongs to no registered company. */
export const NEARBY_COMPANY_ID = 0xffff;
export const NEARBY_VERSION = 1;
export const NEARBY_BYTES = 15;
const TAG_BYTES = 8;
const WINDOW_MS = 15 * 60_000;
const LABEL = 'avchetan/2 nearby';
/** A PC on Wi-Fi and a cable has two addresses; each gets its own broadcast. */
const MOST_ADDRESSES = 3;

function tagFor(hubPublicKey: Uint8Array, window: number): Uint8Array {
  const time = new Uint8Array(8);
  new DataView(time.buffer).setUint32(4, window);
  return hmac(sha256, hubPublicKey, concatBytes(utf8ToBytes(LABEL), time)).slice(0, TAG_BYTES);
}

/** The bytes for one address; `null` when it isn't a local IPv4 address. */
export function nearbyPayload(options: {
  hubPublicKey: Uint8Array;
  address: string;
  port: number;
  nowMs: number;
}): Uint8Array | null {
  const { address, port } = options;
  const parts = ipv4Parts(address);
  if (!parts || !isPrivateNetwork(address)) return null;
  const tag = tagFor(options.hubPublicKey, Math.floor(options.nowMs / WINDOW_MS));
  return Uint8Array.from([NEARBY_VERSION, ...tag, ...parts, port >> 8, port & 255]);
}

/**
 * The address in a broadcast from this phone's hub, as a URL; `null` for anything else. The time
 * window before and after are tried too, for clocks that differ and a window that just ended.
 */
export function readNearby(
  data: Uint8Array,
  { hubPublicKey, nowMs }: { hubPublicKey: Uint8Array; nowMs: number },
): string | null {
  if (data.length !== NEARBY_BYTES || data[0] !== NEARBY_VERSION) return null;
  const window = Math.floor(nowMs / WINDOW_MS);
  const isTag = (tag: Uint8Array) => tag.every((byte, index) => byte === data[1 + index]);
  if (![window, window - 1, window + 1].some((at) => isTag(tagFor(hubPublicKey, at)))) return null;
  const address = data.slice(1 + TAG_BYTES, 5 + TAG_BYTES).join('.');
  const port = new DataView(data.buffer, data.byteOffset).getUint16(5 + TAG_BYTES);
  return port > 0 && isPrivateNetwork(address) ? `http://${address}:${port}` : null;
}

/** The hub's local addresses now, as it tells them itself, and the bytes to broadcast for each. */
export async function hubBroadcasts(deps: {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
}): Promise<{ addresses: string[]; payloads: Uint8Array[] }> {
  const hub = await connectHub(deps);
  const credentials = await loadCredentials(deps.store, deps.secrets);
  const nowMs = Date.parse(deps.store.clock.now());
  const addresses: string[] = [];
  const payloads: Uint8Array[] = [];
  for (const text of credentials ? (await hub.pairing()).urls : []) {
    const url = URL.canParse(text) ? new URL(text) : null;
    if (!credentials || url?.protocol !== 'http:' || payloads.length === MOST_ADDRESSES) continue;
    const payload = nearbyPayload({
      hubPublicKey: credentials.hubPublicKey,
      address: url.hostname,
      port: Number(url.port || 80),
      nowMs,
    });
    if (!payload) continue;
    addresses.push(url.host);
    payloads.push(payload);
  }
  return { addresses, payloads };
}
