import { mkdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { devices, recoveryKeyCopies, serverMeta } from '@avchetan/db/pg';
import { createLogger, toAppError } from '@avchetan/shared';
import { recoveryRecipientSchema } from '@avchetan/sync/protocol';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { ServerIdentity } from '../auth';
import type { ServerDb } from '../db/client';
import { loadRecoveryRecipient } from '../device-keys';
import { replaceFile } from '../hub-data/folder';

const log = createLogger('hub-access');

/**
 * Who may no longer reach the hub, kept beside its backups (ADR-0045): a backup restored later is
 * from before a device was removed or the recovery key replaced, and would undo both. IDs and a
 * public key only, nothing secret.
 */
const hubAccessSchema = z.object({
  version: z.literal(1),
  /** The data this was written for: another epoch at start means older data was put back. */
  dataEpoch: z.uuid(),
  recoveryRecipient: recoveryRecipientSchema.nullable(),
  removed: z.array(z.object({ deviceId: z.uuid(), removedAt: z.iso.datetime() })),
});
type HubAccess = z.infer<typeof hubAccessSchema>;

type Deps = {
  db: ServerDb;
  identity: Pick<ServerIdentity, 'serverId' | 'dataEpoch'>;
  dir: string;
};

/** Named by hub, so data moved in from another hub doesn't replace this one's. */
export const hubAccessPath = (dir: string, serverId: string) =>
  join(dir, `hub-access-${serverId}.json`);

/** Postgres writes a time its own way. */
const isoOf = (instant: string) => new Date(instant).toISOString();

async function readAccess(path: string): Promise<HubAccess | null> {
  try {
    return hubAccessSchema.parse(JSON.parse(await readFile(path, 'utf8')));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      log.warn('hub access file not readable', { code: toAppError(error).code });
    }
    return null;
  }
}

/** Removes again the devices removed since the data was saved, and sets the newer recovery key. */
async function applyAccess(
  { db, identity }: Deps,
  { removed, recoveryRecipient }: HubAccess,
): Promise<void> {
  const again = await db.transaction(async (tx) => {
    let count = 0;
    for (const { deviceId, removedAt } of removed) {
      const rows = await tx
        .update(devices)
        .set({ removedAt })
        .where(and(eq(devices.id, deviceId), isNull(devices.removedAt)))
        .returning({ id: devices.id });
      count += rows.length;
    }
    const ids = removed.map(({ deviceId }) => deviceId);
    if (ids.length > 0) {
      await tx.delete(recoveryKeyCopies).where(inArray(recoveryKeyCopies.deviceId, ids));
    }
    if (recoveryRecipient) {
      await tx
        .update(serverMeta)
        .set({ recoveryRecipient })
        .where(eq(serverMeta.serverId, identity.serverId));
    }
    return count;
  });
  log.info('older hub data: removed devices and recovery key kept', { removedAgain: again });
}

async function currentAccess({ db, identity }: Deps, before: HubAccess | null): Promise<HubAccess> {
  const rows = await db.select({ id: devices.id, removedAt: devices.removedAt }).from(devices);
  const known = new Set(rows.map(({ id }) => id));
  return {
    version: 1,
    dataEpoch: identity.dataEpoch,
    recoveryRecipient: await loadRecoveryRecipient(db, identity.serverId),
    removed: [
      ...rows.flatMap(({ id, removedAt }) =>
        removedAt ? [{ deviceId: id, removedAt: isoOf(removedAt) }] : [],
      ),
      // Not in this data, which is from before they paired. A newer backup may still hold them.
      ...(before?.removed ?? []).filter(({ deviceId }) => !known.has(deviceId)),
    ],
  };
}

/**
 * At start, before the hub listens: applies the file when the data was replaced by older data,
 * then keeps it up to date. Returns what to call after a device pairs or is removed, or the
 * recovery key changes. A file that can't be written never stops the hub.
 */
export async function keepHubAccess(deps: Deps): Promise<() => Promise<void>> {
  const path = hubAccessPath(deps.dir, deps.identity.serverId);
  let last = await readAccess(path);
  if (last && last.dataEpoch !== deps.identity.dataEpoch) await applyAccess(deps, last);

  const save = async () => {
    try {
      const next = await currentAccess(deps, last);
      if (JSON.stringify(next) === JSON.stringify(last)) return;
      await mkdir(deps.dir, { recursive: true });
      await replaceFile(path, `${JSON.stringify(next)}\n`);
      last = next;
    } catch (error) {
      log.warn('hub access file not written', { code: toAppError(error).code });
    }
  };
  // One at a time, so an older list never replaces a newer one.
  let saving = Promise.resolve();
  const changed = () => {
    saving = saving.then(save);
    return saving;
  };
  await changed();
  return changed;
}
