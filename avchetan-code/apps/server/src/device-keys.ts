import { randomBytes } from 'node:crypto';
import type { DevicePlatform, ExtractionMode } from '@avchetan/db';
import { devices, pairingCodes, recoveryKeyCopies, serverMeta } from '@avchetan/db/pg';
import { type Clock, derivedId } from '@avchetan/shared';
import { decodeKey, encodeKey, hubSession, pairAgainProofMatches } from '@avchetan/sync/protocol';
import { and, count, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { ApiError } from './api-error';
import { hashToken, tokenMatches } from './auth';
import type { ServerDb } from './db/client';
import { MAX_DEVICES } from './rate-limit';

/** A pairing code works once, for this long (security spec §2). */
export const PAIRING_CODE_TTL_MS = 10 * 60_000;

/** PCs make pairing codes and may pair with the setup secret; phones can't (security spec §2). */
const PC_PLATFORMS: readonly DevicePlatform[] = ['windows', 'macos', 'linux'];

export const isPc = (platform: DevicePlatform) => PC_PLATFORMS.includes(platform);

/** How a device proves it may pair: a code from a paired PC, or the server's setup secret. */
export type PairingCredential =
  | { kind: 'code'; code: string }
  | { kind: 'setup_secret'; secret: string };

export type PairDeviceRequest = {
  credential: PairingCredential;
  deviceId: string;
  /** The device's X25519 public key, base64url. */
  publicKey: string;
  name: string;
  platform: DevicePlatform;
  extractionMode: ExtractionMode;
  timeZone?: string | null | undefined;
  briefTime?: string | null | undefined;
  /** From a device already paired here: proof it holds the key it replaces. */
  previousKeyProof?: string | undefined;
};

type PairingDeps = {
  db: ServerDb;
  clock: Clock;
  serverId: string;
  /** The hub's secret key: a device key is only taken if a session can be made with it. */
  hubSecretKey: Uint8Array;
  /** The setup secret's hash (protocol 1's `SYNC_TOKEN`). */
  setupSecretHash: string;
  maxDevices?: number;
};

const instantAfter = (now: string, ms: number) => new Date(Date.parse(now) + ms).toISOString();

/**
 * A one-time pairing code for a new device, made by a PC that is already paired with its own
 * key. Only the code's hash is kept; the code itself goes into the PC's QR and nowhere else.
 */
export async function createPairingCode(
  { db, clock }: Pick<PairingDeps, 'db' | 'clock'>,
  deviceId: string,
  /** The recovery key sealed for the new device (ADR-0036); the hub can't open it. */
  sealedRecoveryKey?: string,
): Promise<{ code: string; expiresAt: string }> {
  const [device] = await db
    .select({ platform: devices.platform, publicKey: devices.publicKey })
    .from(devices)
    .where(eq(devices.id, deviceId));
  if (!device?.publicKey || !isPc(device.platform)) {
    throw new ApiError(
      403,
      'pairing_code_not_allowed',
      'Only a PC paired with this hub can pair a new device',
    );
  }
  const now = clock.now();
  // Codes that can no longer be used are kept only until the next code is made.
  await db
    .delete(pairingCodes)
    .where(or(lte(pairingCodes.expiresAt, now), isNotNull(pairingCodes.usedAt)));

  const code = randomBytes(16).toString('base64url');
  const expiresAt = instantAfter(now, PAIRING_CODE_TTL_MS);
  await db.insert(pairingCodes).values({
    codeHash: hashToken(code),
    createdByDevice: deviceId,
    createdAt: now,
    expiresAt,
    sealedRecoveryKey: sealedRecoveryKey ?? null,
  });
  return { code, expiresAt };
}

/**
 * Pairs a device: checks its code or the setup secret, then keeps its public key. Pairing again
 * (a device from v0.5, or one whose key was replaced) replaces the key it had. The code is used
 * up in the same transaction, so two devices can't both pair with one code.
 */
export async function pairDevice(
  deps: PairingDeps,
  request: PairDeviceRequest,
): Promise<{
  deviceId: string;
  serverTime: string;
  recoveryRecipient: string | null;
  sealedRecoveryKey: string | null;
}> {
  const { db, clock, maxDevices = MAX_DEVICES } = deps;
  const devicePublic = decodeKey(request.publicKey);
  const ids = { serverId: deps.serverId, deviceId: request.deviceId };
  if (!devicePublic || !hubSession(deps.hubSecretKey, devicePublic, ids)) {
    throw new ApiError(400, 'device_key_invalid', "This device's key can't be used");
  }

  return db.transaction(async (tx) => {
    // Making a new recovery key takes the same lock (recovery-key.ts), so a device can't pair
    // between the hub listing who needs a copy and storing the copies.
    await tx
      .select({ serverId: serverMeta.serverId })
      .from(serverMeta)
      .where(eq(serverMeta.serverId, deps.serverId))
      .for('update');
    const now = clock.now();
    const sealedRecoveryKey = await useCredential(tx, deps, request, now);
    await checkPairingAgain(tx, deps, request, devicePublic);

    const [known] = await tx
      .select({ id: devices.id, publicKey: devices.publicKey })
      .from(devices)
      .where(eq(devices.id, request.deviceId));
    if (!known) {
      // A removed device no longer counts: removing one makes room for another.
      const [{ value } = { value: 0 }] = await tx
        .select({ value: count() })
        .from(devices)
        .where(isNull(devices.removedAt));
      if (value >= maxDevices) {
        throw new ApiError(409, 'device_limit', 'This server has as many devices as it takes', {
          max: maxDevices,
        });
      }
    }
    const publicKey = encodeKey(devicePublic);
    const brief = {
      ...(request.timeZone !== undefined ? { timeZone: request.timeZone } : {}),
      ...(request.briefTime !== undefined ? { briefTime: request.briefTime } : {}),
    };
    const { name, platform, extractionMode } = request;
    await tx
      .insert(devices)
      .values({
        id: request.deviceId,
        name,
        platform,
        extractionMode,
        ...brief,
        publicKey,
        createdAt: now,
        lastSeenAt: now,
      })
      .onConflictDoUpdate({
        target: devices.id,
        // The platform stays the one it first paired with: a phone can't pair again as a PC.
        // Pairing again also brings back a removed device, with its new key.
        set: { name, extractionMode, ...brief, publicKey, lastSeenAt: now, removedAt: null },
      });
    if (known?.publicKey !== publicKey) {
      // A new recovery key's copy waiting for this device was sealed to its old key (ADR-0037).
      await tx.delete(recoveryKeyCopies).where(eq(recoveryKeyCopies.deviceId, request.deviceId));
    }
    const recoveryRecipient = await loadRecoveryRecipient(tx, deps.serverId);
    return { deviceId: request.deviceId, serverTime: now, recoveryRecipient, sealedRecoveryKey };
  });
}

/**
 * A device the hub already knows, paired with a key and not removed, replaces that key only with
 * proof it holds it (`pairAgainProof`), so a pairing code can't take over another device's ID.
 * The setup secret may replace it too: it already pairs any PC, and the desktop hub's own PC
 * pairs with it at every start. Nothing pairs as the server's own device.
 */
async function checkPairingAgain(
  tx: ServerDb,
  deps: PairingDeps,
  request: PairDeviceRequest,
  devicePublic: Uint8Array,
): Promise<void> {
  const refuse = () =>
    new ApiError(
      409,
      'device_already_paired',
      'This device is already paired with your hub. Remove it on a paired PC, then pair it again',
    );
  if (request.deviceId === serverDeviceIdOf(deps.serverId)) throw refuse();
  const [known] = await tx
    .select({ publicKey: devices.publicKey, removedAt: devices.removedAt })
    .from(devices)
    .where(eq(devices.id, request.deviceId));
  const oldPublic = known?.publicKey ? decodeKey(known.publicKey) : null;
  if (!oldPublic || known?.removedAt) return;
  if (request.credential.kind === 'setup_secret') return;
  const ids = { serverId: deps.serverId, deviceId: request.deviceId };
  const proven =
    request.previousKeyProof !== undefined &&
    pairAgainProofMatches(
      deps.hubSecretKey,
      oldPublic,
      ids,
      devicePublic,
      request.previousKeyProof,
    );
  if (!proven) throw refuse();
}

/** The recovery key's public half (ADR-0036), or null while no device has set one. */
export async function loadRecoveryRecipient(
  db: ServerDb,
  serverId: string,
): Promise<string | null> {
  const [meta] = await db
    .select({ recipient: serverMeta.recoveryRecipient })
    .from(serverMeta)
    .where(eq(serverMeta.serverId, serverId));
  return meta?.recipient ?? null;
}

/**
 * The first device with a recovery key sets its public half; later ones get the value already
 * there, so a device that came second learns which key to ask the person for.
 */
export async function setRecoveryRecipient(
  db: ServerDb,
  serverId: string,
  recipient: string,
): Promise<string> {
  await db
    .update(serverMeta)
    .set({ recoveryRecipient: recipient })
    .where(and(eq(serverMeta.serverId, serverId), isNull(serverMeta.recoveryRecipient)));
  return (await loadRecoveryRecipient(db, serverId)) ?? recipient;
}

async function useCredential(
  tx: ServerDb,
  deps: PairingDeps,
  request: PairDeviceRequest,
  now: string,
): Promise<string | null> {
  const { credential } = request;
  if (credential.kind === 'setup_secret') {
    // A phone pairs from a PC's code, so a setup secret seen on a phone can't add one.
    if (!isPc(request.platform) || !tokenMatches(credential.secret, deps.setupSecretHash)) {
      throw new ApiError(401, 'setup_secret_refused', "The server's setup secret doesn't match");
    }
    return null;
  }
  const codeHash = hashToken(credential.code);
  const usable = and(
    eq(pairingCodes.codeHash, codeHash),
    isNull(pairingCodes.usedAt),
    gt(pairingCodes.expiresAt, now),
  );
  const [waiting] = await tx
    .select({ sealedRecoveryKey: pairingCodes.sealedRecoveryKey })
    .from(pairingCodes)
    .where(usable);
  const used = await tx
    .update(pairingCodes)
    // Handed out once: the sealed key goes with this answer and isn't kept.
    .set({ usedAt: now, usedByDevice: request.deviceId, sealedRecoveryKey: null })
    .where(usable)
    .returning({ codeHash: pairingCodes.codeHash });
  if (used.length === 0 || !waiting) {
    throw new ApiError(
      401,
      'pairing_code_refused',
      'This pairing code has expired or was already used. Make a new one on a paired PC',
    );
  }
  return waiting.sealedRecoveryKey;
}

/**
 * Removes a device (security spec §5): the hub stops taking its key at once. Only a PC paired
 * with the hub may remove one, never itself (it would lock itself out) nor the server's own
 * device. The row and key stay, so the removed device is told why it can't sync; its own copy
 * of the data stays on it (no remote wipe). Removing a removed device again changes nothing.
 */
export async function removeDevice(
  { db, clock }: Pick<PairingDeps, 'db' | 'clock'>,
  byDeviceId: string,
  deviceId: string,
): Promise<void> {
  const [by] = await db
    .select({ platform: devices.platform, publicKey: devices.publicKey })
    .from(devices)
    .where(eq(devices.id, byDeviceId));
  if (!by?.publicKey || !isPc(by.platform)) {
    throw new ApiError(
      403,
      'device_remove_not_allowed',
      'Only a PC paired with this hub can remove a device',
    );
  }
  const [target] = await db
    .select({ platform: devices.platform })
    .from(devices)
    .where(eq(devices.id, deviceId));
  if (!target || target.platform === 'server' || deviceId === byDeviceId) {
    throw new ApiError(
      409,
      'device_not_removable',
      'This device can’t be removed here. Check the list again',
    );
  }
  await db.transaction(async (tx) => {
    await tx
      .update(devices)
      .set({ removedAt: clock.now() })
      .where(and(eq(devices.id, deviceId), isNull(devices.removedAt)));
    // A removed device gets no new recovery key (ADR-0037).
    await tx.delete(recoveryKeyCopies).where(eq(recoveryKeyCopies.deviceId, deviceId));
  });
}

/** The server's own device: the same ID on every start, so it is one device however often it restarts. */
export const serverDeviceIdOf = (serverId: string) => derivedId('server-device', serverId);

/**
 * The server's own device (fallback/server-device.ts) pairs without a code: it runs inside the
 * hub. It makes a new key on every start, held only in memory, and this keeps its public half.
 */
export async function registerServerDevice(
  { db, clock }: Pick<PairingDeps, 'db' | 'clock'>,
  device: { deviceId: string; publicKey: Uint8Array },
): Promise<void> {
  const now = clock.now();
  const publicKey = encodeKey(device.publicKey);
  await db
    .insert(devices)
    .values({
      id: device.deviceId,
      name: 'Server',
      platform: 'server',
      extractionMode: 'self',
      publicKey,
      createdAt: now,
      lastSeenAt: now,
    })
    .onConflictDoUpdate({
      target: devices.id,
      set: { publicKey, lastSeenAt: now, removedAt: null },
    });
}
