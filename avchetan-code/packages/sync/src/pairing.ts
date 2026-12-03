import type { ClientStore } from '@avchetan/db/sqlite';
import {
  type HttpFetch,
  isOnThisDevice,
  isTailscale,
  type SecretStore,
  SyncError,
  toAppError,
  ValidationError,
} from '@avchetan/shared';
import { z } from 'zod';
import { fetchHealth, requestPairing } from './api-client';
import { saveConnection } from './config';
import type { SyncDevice } from './engine';
import { connectHub } from './find-server';
import {
  decodeKey,
  hubKeyProofMatches,
  newHealthChallenge,
  newKeyPair,
  type PairingCredential,
  publicKeySchema,
  type StatusResponse,
} from './protocol';

const PREFIX = 'avchetan://pair?';
/** The phone's Sync screen shows a home and an away address, plus one spare. */
const MAX_URLS = 3;

const linkSchema = z.object({
  v: z.literal('2'),
  server: z.uuid(),
  urls: z
    .string()
    .transform((value) => value.split(',').filter(Boolean))
    .pipe(z.array(z.url()).min(1)),
  hub: publicKeySchema,
  code: z.string().min(16).max(64),
});

export type PairingDeps = {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'set'>;
  /** What the hub keeps about this device (its name in the Devices list, its mode). */
  device: SyncDevice | (() => Promise<SyncDevice>);
};

/**
 * What the pairing QR carries (security spec §4): the hub, where it is, its public key and a
 * one-time code. Nothing in it lets anyone sync: the code works once, for 10 minutes.
 */
export type PairingLink = {
  serverId: string;
  urls: readonly string[];
  hubPublicKey: string;
  code: string;
};

/** What the desktop shows as a QR code (docs/architecture/deployment-modes.md#pairing). */
export function buildPairingLink({ serverId, urls, hubPublicKey, code }: PairingLink): string {
  const query = new URLSearchParams({
    v: '2',
    server: serverId,
    urls: urls.join(','),
    hub: hubPublicKey,
    code,
  });
  return `${PREFIX}${query}`;
}

/**
 * Reads a scanned or pasted pairing code. A pasted one may come wrapped over lines or with spaces
 * by the app it was carried in; a code never holds whitespace, so all of it is dropped.
 */
export function parsePairingLink(text: string): PairingLink {
  const trimmed = text.replace(/\s+/g, '');
  const query = trimmed.startsWith(PREFIX) ? trimmed.slice(PREFIX.length).split('#')[0] : null;
  const fields = query === null ? null : Object.fromEntries(new URLSearchParams(query));
  if (fields?.v === '1') {
    throw new ValidationError(
      'pairing_code_outdated',
      'This code is from an older Avchetan. Update Avchetan on the PC, then make a new code',
    );
  }
  const parsed = fields ? linkSchema.safeParse(fields) : null;
  if (!parsed?.success) {
    throw new ValidationError('invalid_pairing_code', "This isn't an Avchetan pairing code");
  }
  const { server, urls, hub, code } = parsed.data;
  return { serverId: server, urls, hubPublicKey: hub, code };
}

type Proven = 'proven' | 'wrong' | 'unreachable' | 'error';

/** Whether the hub at `url` is `serverId` and holds the private half of `hubPublicKey`. */
async function proveHub(
  fetch: HttpFetch,
  url: string,
  serverId: string | null,
  hubPublicKey: Uint8Array,
): Promise<{ result: Proven; serverId?: string }> {
  const challenge = newHealthChallenge();
  try {
    const health = await fetchHealth(fetch, url, challenge.challenge);
    if (serverId && health.serverId !== serverId) return { result: 'wrong' };
    const proven =
      health.proof !== undefined &&
      hubKeyProofMatches(challenge, hubPublicKey, health.serverId, health.proof);
    return proven ? { result: 'proven', serverId: health.serverId } : { result: 'wrong' };
  } catch (error) {
    return { result: toAppError(error).code === 'server_unreachable' ? 'unreachable' : 'error' };
  }
}

/**
 * Makes this device's key, has the hub at `baseUrl` keep its public half, and saves the
 * connection. The private half never leaves this device.
 */
async function pairAt(
  deps: PairingDeps,
  target: {
    baseUrl: string;
    urls: readonly string[];
    serverId: string;
    hubPublicKey: string;
    trustLocalNetwork: boolean;
    credential: PairingCredential;
  },
): Promise<void> {
  const hubPublic = decodeKey(target.hubPublicKey);
  if (!hubPublic) throw new ValidationError('invalid_pairing_code', "The hub's key isn't valid");
  const device = typeof deps.device === 'function' ? await deps.device() : deps.device;
  const keyPair = newKeyPair();
  await requestPairing({
    fetch: deps.fetch,
    baseUrl: target.baseUrl,
    serverId: target.serverId,
    deviceId: deps.store.deviceId,
    hubPublicKey: hubPublic,
    keyPair,
    now: () => deps.store.clock.now(),
    request: { ...device, credential: target.credential },
  });
  await saveConnection(deps.store, deps.secrets, {
    urls: target.urls,
    trustLocalNetwork: target.trustLocalNetwork,
    serverId: target.serverId,
    hubPublicKey: target.hubPublicKey,
    deviceSecretKey: keyPair.secretKey,
  });
}

/**
 * Pairs this device from a scanned or pasted code: tries every address at once, keeps those where the hub
 * the code names proves it holds the code's key, and pairs there. Tailscale addresses stay even
 * when they don't answer now, because they are for when the phone is away from home.
 */
export async function pairWithLink(deps: PairingDeps, text: string): Promise<{ urls: string[] }> {
  const link = parsePairingLink(text);
  const hubPublic = decodeKey(link.hubPublicKey) as Uint8Array;
  const answers = await Promise.all(
    link.urls.map((url) => proveHub(deps.fetch, url, link.serverId, hubPublic)),
  );
  const reached = link.urls.filter((_, index) => answers[index]?.result === 'proven');
  const [baseUrl] = reached;
  if (!baseUrl) {
    if (answers.some(({ result }) => result === 'wrong')) {
      throw new SyncError('wrong_server', 'A different Avchetan server answered at that address');
    }
    throw new SyncError(
      'server_unreachable',
      "This device couldn't reach the hub. Check that both are on the same Wi-Fi",
    );
  }
  const away = link.urls.filter(
    (url, index) => answers[index]?.result === 'unreachable' && isTailscale(new URL(url).hostname),
  );
  const urls = [...reached, ...away].slice(0, MAX_URLS);
  // The code came from the user's own screen, so its home addresses are trusted.
  await pairAt(deps, {
    baseUrl,
    urls,
    serverId: link.serverId,
    hubPublicKey: link.hubPublicKey,
    trustLocalNetwork: true,
    credential: { kind: 'code', code: link.code },
  });
  return { urls };
}

/**
 * Pairs a PC with a server's setup secret (security spec §2): a Cloud server or a Docker hub
 * that has no paired PC yet. The server's public key comes from its setup guide, never from the
 * network, and the server must prove it holds the private half before the secret is sent.
 */
export async function pairWithSetupSecret(
  deps: PairingDeps,
  options: { url: string; hubPublicKey: string; secret: string; trustLocalNetwork: boolean },
): Promise<void> {
  const hubPublic = decodeKey(options.hubPublicKey.trim());
  if (!hubPublic) {
    throw new ValidationError('invalid_hub_key', "That isn't a server key. Copy it again");
  }
  const url = options.url.trim().replace(/\/+$/, '');
  const { result, serverId } = await proveHub(deps.fetch, url, null, hubPublic);
  if (result === 'wrong') {
    throw new SyncError('wrong_server', "The server at that address doesn't hold that key");
  }
  if (result !== 'proven' || !serverId) {
    throw new SyncError('server_unreachable', 'The server did not answer');
  }
  await pairAt(deps, {
    baseUrl: url,
    urls: [url],
    serverId,
    hubPublicKey: options.hubPublicKey.trim(),
    trustLocalNetwork: options.trustLocalNetwork,
    credential: { kind: 'setup_secret', secret: options.secret },
  });
}

/**
 * Pairs this PC with the hub it runs itself (security spec §2), with the setup secret it gave
 * that hub. Only on this PC's own address, where the hub's public key can be read from its health
 * check: nothing else listens there but programs of this user, who can read the key anyway.
 */
export async function pairWithOwnHub(
  deps: PairingDeps,
  options: { url: string; secret: string },
): Promise<void> {
  if (!isOnThisDevice(new URL(options.url).hostname)) {
    throw new ValidationError('insecure_server_url', 'Only the hub on this PC pairs this way');
  }
  let health: Awaited<ReturnType<typeof fetchHealth>>;
  try {
    health = await fetchHealth(deps.fetch, options.url);
  } catch (error) {
    throw new SyncError('server_unreachable', 'The hub on this PC did not answer', {
      cause: error,
    });
  }
  await pairWithSetupSecret(deps, {
    url: options.url,
    hubPublicKey: health.hubPublicKey,
    secret: options.secret,
    trustLocalNetwork: false,
  });
}

type ServerDeps = {
  store: ClientStore;
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
};

/**
 * The pairing code for another device: this device's hub, its addresses and key, and a new
 * one-time code. Only a PC paired with the hub gets a code.
 */
export async function loadPairingLink(deps: ServerDeps): Promise<string> {
  const api = await connectHub(deps);
  const [{ serverId, urls }, { code }] = await Promise.all([api.pairing(), api.pairingCode()]);
  if (urls.length === 0) {
    throw new SyncError('no_pairing_address', "The hub doesn't know an address a phone can reach");
  }
  const hubPublicKey = (await deps.store.sync.getState('hub_public_key')) ?? '';
  return buildPairingLink({ serverId, urls, hubPublicKey, code });
}

/** Removes another device from the hub: its key stops working at once (security spec §5). */
export async function removeHubDevice(deps: ServerDeps, deviceId: string): Promise<void> {
  await (await connectHub(deps)).removeDevice(deviceId);
}

/** The server's devices and waiting entries, for a settings screen. */
export async function loadServerStatus(deps: ServerDeps): Promise<StatusResponse> {
  return (await connectHub(deps)).status();
}
