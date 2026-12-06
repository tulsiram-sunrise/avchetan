import { type ClientStore, defineSetting, setSyncState } from '@avchetan/db/sqlite';
import {
  isOnThisDevice,
  isPrivateNetwork,
  isTailscale,
  type SecretName,
  type SecretStore,
  ValidationError,
} from '@avchetan/shared';
import { z } from 'zod';
import { type DeviceCredentials, decodeKey, encodeKey, publicKeySchema } from './protocol';

/** This device's X25519 private key for its hub (ADR-0035), base64url. Never leaves the store. */
export const DEVICE_KEY_SECRET: SecretName = 'sync:deviceKey';

/**
 * Where v0.5 kept the shared sync token. On a Docker or Cloud server that token is still the
 * setup secret that pairs a PC, so it doesn't stay on a device once it pairs with its own key
 * (Day 16 security review).
 */
export const PROTOCOL_1_TOKEN_SECRET: SecretName = 'sync:token';

const serverUrlsSchema = z.array(z.url());
const SERVER_URLS_SETTING = defineSetting('sync.serverUrls', serverUrlsSchema, []);

/** Addresses of one server, tried in order: home network first, then Tailscale. */
export async function loadServerUrls(store: ClientStore): Promise<string[]> {
  return SERVER_URLS_SETTING.load(store.db);
}

/**
 * Plain HTTP is only allowed where that is safe, or on a home network the user chose to trust
 * (docs/conventions/security-and-privacy.md#transport). Protocol 2 seals every body anyway; the
 * rule stays so an address can't be swapped for one on the open internet without HTTPS.
 */
export function assertSafeServerUrl(url: string, trustLocalNetwork: boolean): void {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') return;
  const host = parsed.hostname;
  if (parsed.protocol === 'http:') {
    if (isOnThisDevice(host) || isTailscale(host)) return;
    if (isPrivateNetwork(host)) {
      if (trustLocalNetwork) return;
      throw new ValidationError(
        'untrusted_local_network',
        'Turn on "Trust this home network" to use this address',
      );
    }
  }
  throw new ValidationError('insecure_server_url', 'This address needs https://');
}

/** Where this device's hub is and which hub it is, as pairing found it. */
export type Connection = {
  urls: readonly string[];
  trustLocalNetwork: boolean;
  serverId: string;
  /** The hub's public key, base64url, from the pairing QR or this PC's own hub. */
  hubPublicKey: string;
};

/** Cleans and checks addresses as they are saved. */
export function cleanServerUrls(urls: readonly string[], trustLocalNetwork: boolean): string[] {
  const cleaned = serverUrlsSchema.parse(
    urls.map((url) => url.trim().replace(/\/+$/, '')).filter((url) => url.length > 0),
  );
  for (const url of cleaned) assertSafeServerUrl(url, trustLocalNetwork);
  return cleaned;
}

/**
 * Saves a paired connection: the device's key first, so the engine, which may start as soon as
 * the addresses exist, never finds addresses without it. Only pairing calls this; sync only
 * talks to the hub saved here (`expected_server_id`, `hub_public_key`).
 */
export async function saveConnection(
  store: ClientStore,
  secrets: Pick<SecretStore, 'set' | 'delete'>,
  connection: Connection & { deviceSecretKey: Uint8Array },
): Promise<void> {
  const cleaned = cleanServerUrls(connection.urls, connection.trustLocalNetwork);
  const hubPublicKey = publicKeySchema.parse(connection.hubPublicKey);
  await secrets.set(DEVICE_KEY_SECRET, encodeKey(connection.deviceSecretKey));
  await secrets.delete(PROTOCOL_1_TOKEN_SECRET);
  await store.write(async (tx) => {
    await SERVER_URLS_SETTING.save(tx, cleaned, store.clock.now());
    await setSyncState(tx, 'expected_server_id', connection.serverId);
    await setSyncState(tx, 'hub_public_key', hubPublicKey);
  });
}

/** New addresses for the hub this device is already paired with (Settings, the hub's port). */
export async function saveServerUrls(
  store: ClientStore,
  urls: readonly string[],
  trustLocalNetwork: boolean,
): Promise<void> {
  const cleaned = cleanServerUrls(urls, trustLocalNetwork);
  await store.write((tx) => SERVER_URLS_SETTING.save(tx, cleaned, store.clock.now()));
}

export async function removeConnection(
  store: ClientStore,
  secrets: Pick<SecretStore, 'delete'>,
): Promise<void> {
  await store.write(async (tx) => {
    await SERVER_URLS_SETTING.save(tx, [], store.clock.now());
    await setSyncState(tx, 'expected_server_id', '');
    await setSyncState(tx, 'hub_public_key', '');
    // The recovery key stays on this device; it just no longer has to match a hub's.
    await setSyncState(tx, 'recovery_recipient', '');
  });
  await secrets.delete(DEVICE_KEY_SECRET);
  await secrets.delete(PROTOCOL_1_TOKEN_SECRET);
}

/** Whether this device holds a key for a hub: it was paired, and not removed since. */
export async function isPaired(
  store: ClientStore,
  secrets: Pick<SecretStore, 'get'>,
): Promise<boolean> {
  return (await loadCredentials(store, secrets)) !== null;
}

/** What this device signs in with; `null` until it is paired (or after a v0.5 token only). */
export async function loadCredentials(
  store: ClientStore,
  secrets: Pick<SecretStore, 'get'>,
): Promise<DeviceCredentials | null> {
  const secretKey = decodeKey((await secrets.get(DEVICE_KEY_SECRET)) ?? '');
  const hubPublicKey = decodeKey((await store.sync.getState('hub_public_key')) ?? '');
  const serverId = (await store.sync.getState('expected_server_id')) ?? '';
  if (!secretKey || !hubPublicKey || !serverId) return null;
  return { serverId, deviceId: store.deviceId, secretKey, hubPublicKey };
}
