import { devices, pairingCodes, recoveryKeyCopies, serverMeta } from '@avchetan/db/pg';
import type { NewRecoveryKeyRequest, RecoveryCopyResponse } from '@avchetan/sync/protocol';
import { and, eq, isNotNull, isNull, ne } from 'drizzle-orm';
import { ApiError } from './api-error';
import type { ServerDb } from './db/client';
import { isPc } from './device-keys';

/**
 * A new recovery key (ADR-0037). A paired PC makes it, seals it to every other device's own key,
 * and leaves the copies here; each device takes its copy when it next settles with the hub. The
 * hub only keeps the copies: it holds no device's private key, so it can't open them.
 */

type Deps = { db: ServerDb; serverId: string; now: string };

const notAllowed = () =>
  new ApiError(
    403,
    'recovery_key_not_allowed',
    'Only a PC paired with this hub can make a new recovery key',
  );

/** Only a PC paired with its own key makes a new key, as with pairing codes and Remove. */
async function checkPc(db: ServerDb, byDeviceId: string): Promise<void> {
  const [by] = await db
    .select({ platform: devices.platform, publicKey: devices.publicKey })
    .from(devices)
    .where(and(eq(devices.id, byDeviceId), isNull(devices.removedAt)));
  if (!by?.publicKey || !isPc(by.platform)) throw notAllowed();
}

/**
 * Every device that needs a copy, with the key it paired with: paired, not removed, and not the
 * server's own device. The PC making the key is one of them: if it stops before keeping the new
 * key, it takes its own copy at the next start like any other device.
 */
async function devicesNeedingCopies(db: ServerDb) {
  const rows = await db
    .select({ deviceId: devices.id, publicKey: devices.publicKey })
    .from(devices)
    .where(
      and(isNotNull(devices.publicKey), isNull(devices.removedAt), ne(devices.platform, 'server')),
    )
    .orderBy(devices.id);
  return rows.flatMap((row) => (row.publicKey ? [{ ...row, publicKey: row.publicKey }] : []));
}

/** `POST /v2/recovery-key/devices`: who the PC seals the new key for. */
export async function listRecoveryKeyDevices(
  db: ServerDb,
  byDeviceId: string,
): Promise<{ devices: { deviceId: string; publicKey: string }[] }> {
  await checkPc(db, byDeviceId);
  return { devices: await devicesNeedingCopies(db) };
}

/**
 * `POST /v2/recovery-key`: in one transaction, the new public half replaces the hub's, the
 * copies replace any older ones, and unused pairing codes are voided (their sealed transfer
 * still carries the old key). Refused unless there is exactly one copy for each device
 * `listRecoveryKeyDevices` would list now, so a device that paired meanwhile isn't left out.
 */
export async function replaceRecoveryKey(
  { db, serverId, now }: Deps,
  byDeviceId: string,
  request: NewRecoveryKeyRequest,
): Promise<{ recipient: string }> {
  return db.transaction(async (tx) => {
    // Pairing takes the same lock, so a device can't pair between the check and the change.
    await tx
      .select({ serverId: serverMeta.serverId })
      .from(serverMeta)
      .where(eq(serverMeta.serverId, serverId))
      .for('update');
    await checkPc(tx, byDeviceId);
    const expected = (await devicesNeedingCopies(tx)).map((d) => d.deviceId).sort();
    const sent = request.copies.map((copy) => copy.deviceId).sort();
    const same =
      new Set(sent).size === sent.length &&
      sent.length === expected.length &&
      sent.every((id, index) => id === expected[index]);
    if (!same) {
      throw new ApiError(
        409,
        'recovery_key_devices_changed',
        'A device was paired or removed while the new recovery key was being made. Try again',
      );
    }
    await tx
      .update(serverMeta)
      .set({ recoveryRecipient: request.recipient })
      .where(eq(serverMeta.serverId, serverId));
    await tx.delete(recoveryKeyCopies);
    if (request.copies.length > 0) {
      await tx.insert(recoveryKeyCopies).values(
        request.copies.map(({ deviceId, copy }) => ({
          deviceId,
          copy,
          recipient: request.recipient,
          createdAt: now,
        })),
      );
    }
    await tx.delete(pairingCodes).where(isNull(pairingCodes.usedAt));
    return { recipient: request.recipient };
  });
}

/**
 * `POST /v2/recovery-key/copy`: the hub's key and this device's copy of it, if a PC left one.
 * A copy for an older key (another key was made since) is not handed out.
 */
export async function loadRecoveryCopy(
  db: ServerDb,
  serverId: string,
  deviceId: string,
): Promise<RecoveryCopyResponse> {
  const [meta] = await db
    .select({ recipient: serverMeta.recoveryRecipient })
    .from(serverMeta)
    .where(eq(serverMeta.serverId, serverId));
  const recipient = meta?.recipient ?? null;
  if (!recipient) return { recipient: null, copy: null };
  const [row] = await db
    .select({ copy: recoveryKeyCopies.copy })
    .from(recoveryKeyCopies)
    .where(
      and(eq(recoveryKeyCopies.deviceId, deviceId), eq(recoveryKeyCopies.recipient, recipient)),
    );
  return { recipient, copy: row?.copy ?? null };
}

/** `POST /v2/recovery-key/copy/taken`: the device keeps the key, so its copy goes. */
export async function deleteRecoveryCopy(
  db: ServerDb,
  deviceId: string,
  recipient?: string,
): Promise<boolean> {
  const deleted = await db
    .delete(recoveryKeyCopies)
    .where(
      and(
        eq(recoveryKeyCopies.deviceId, deviceId),
        recipient === undefined ? undefined : eq(recoveryKeyCopies.recipient, recipient),
      ),
    )
    .returning({ deviceId: recoveryKeyCopies.deviceId });
  return deleted.length > 0;
}
