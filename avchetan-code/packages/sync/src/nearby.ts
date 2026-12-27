import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type HttpFetch,
  ipv4Parts,
  isPrivateNetwork,
  type SecretStore,
  SyncError,
} from '@avchetan/shared';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { concatBytes, utf8ToBytes } from '@noble/hashes/utils.js';
import { loadCredentials, loadServerUrls } from './config';
import { connectHub, tryFound, usableLearned } from './find-server';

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

/** Clocks differ, and a window may have just ended: the one before and after count too. */
function windowsAround(nowMs: number): number[] {
  const window = Math.floor(nowMs / WINDOW_MS);
  return [window, window - 1, window + 1];
}

/** How this phone's hub's broadcasts can start now, so the phone listens for nothing else. */
export function nearbyPrefixes(hubPublicKey: Uint8Array, nowMs: number): Uint8Array[] {
  return windowsAround(nowMs).map((window) =>
    Uint8Array.from([NEARBY_VERSION, ...tagFor(hubPublicKey, window)]),
  );
}

/** The address in a broadcast from this phone's hub, as a URL; `null` for anything else. */
export function readNearby(
  data: Uint8Array,
  { hubPublicKey, nowMs }: { hubPublicKey: Uint8Array; nowMs: number },
): string | null {
  if (data.length !== NEARBY_BYTES || data[0] !== NEARBY_VERSION) return null;
  const starts = (prefix: Uint8Array) => prefix.every((byte, index) => byte === data[index]);
  if (!nearbyPrefixes(hubPublicKey, nowMs).some(starts)) return null;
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

/**
 * How a search ended. `unreachable`: the PC was heard, but no address it gave leads to the hub.
 * `untrusted`: this phone syncs over Tailscale only, and the person hasn't said it may use an
 * address on a home network (docs/conventions/security-and-privacy.md#transport).
 */
export type NearbyFind =
  | { state: 'found' | 'nothing' | 'unreachable' }
  | { state: 'untrusted'; url: string };

/** One search by a phone: `listen` hears broadcasts that start with one of the prefixes. */
export async function findHubNearby(
  deps: { store: ClientStore; fetch: HttpFetch; secrets: Pick<SecretStore, 'get'> },
  listen: (prefixes: Uint8Array[]) => Promise<Uint8Array[]>,
): Promise<NearbyFind> {
  const { store } = deps;
  const saved = await loadServerUrls(store);
  const credentials = await loadCredentials(store, deps.secrets);
  if (saved.length === 0 || !credentials) {
    throw new SyncError('not_configured', 'Set up Sync first, so this device can reach your hub');
  }
  const { hubPublicKey } = credentials;
  const heard = await listen(nearbyPrefixes(hubPublicKey, Date.parse(store.clock.now())));
  const nowMs = Date.parse(store.clock.now());
  const urls = new Set<string>();
  for (const data of heard) {
    const url = readNearby(data, { hubPublicKey, nowMs });
    if (url) urls.add(url);
  }
  const [first] = urls;
  if (!first) return { state: 'nothing' };
  // A saved address is worth another try: the hub may have just started.
  const usable = [...urls].filter((url) => saved.includes(url));
  usable.push(...usableLearned([...urls], saved));
  if (usable.length === 0) return { state: 'untrusted', url: first };
  const found = await tryFound(deps, credentials, usable, saved);
  return { state: found ? 'found' : 'unreachable' };
}
