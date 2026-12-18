import { and, asc, count, eq, gte, inArray, isNull, lt, lte, or } from 'drizzle-orm';
import { rawLogs } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { RawLog } from '../repos/raw-logs';
import { live } from '../synced';

/**
 * Raw logs this device may process now: its own captures, still pending, not leased,
 * under the attempt cap and past their backoff (docs/architecture/extraction-pipeline.md).
 * Private logs only when `includePrivate`: without a local model they wait
 * (docs/product/private-entries.md).
 */
export function claimablePendingLogs(
  db: ClientDb,
  options: {
    deviceId: string;
    now: string;
    maxAttempts: number;
    limit: number;
    includePrivate: boolean;
  },
): Promise<RawLog[]> {
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.status, 'pending_llm'),
        eq(rawLogs.originDeviceId, options.deviceId),
        options.includePrivate ? undefined : eq(rawLogs.privacy, 'normal'),
        lt(rawLogs.processingAttempts, options.maxAttempts),
        or(isNull(rawLogs.processingLeaseUntil), lt(rawLogs.processingLeaseUntil, options.now)),
        or(isNull(rawLogs.nextAttemptAt), lte(rawLogs.nextAttemptAt, options.now)),
      ),
    )
    .orderBy(asc(rawLogs.capturedAt))
    .limit(options.limit);
}

/**
 * Of the given raw logs, those still claimable now, whichever device captured them. The server
 * picks the candidates (grace period, delegating devices); this checks the replica agrees.
 */
export function claimableLogsAmong(
  db: ClientDb,
  options: { ids: readonly string[]; now: string; maxAttempts: number; limit: number },
): Promise<RawLog[]> {
  if (options.ids.length === 0) return Promise.resolve([]);
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        inArray(rawLogs.id, [...options.ids]),
        eq(rawLogs.status, 'pending_llm'),
        lt(rawLogs.processingAttempts, options.maxAttempts),
        or(isNull(rawLogs.processingLeaseUntil), lt(rawLogs.processingLeaseUntil, options.now)),
        or(isNull(rawLogs.nextAttemptAt), lte(rawLogs.nextAttemptAt, options.now)),
      ),
    )
    .orderBy(asc(rawLogs.capturedAt))
    .limit(options.limit);
}

/**
 * Own logs out of attempts but still pending: each try was cut off before it could record a
 * failure, for example because Android stopped the app. Nothing would ever pick these up.
 */
export function abandonedPendingLogs(
  db: ClientDb,
  options: { deviceId: string; now: string; maxAttempts: number; limit: number },
): Promise<RawLog[]> {
  return db
    .select()
    .from(rawLogs)
    .where(
      and(
        live(rawLogs),
        eq(rawLogs.status, 'pending_llm'),
        eq(rawLogs.originDeviceId, options.deviceId),
        gte(rawLogs.processingAttempts, options.maxAttempts),
        or(isNull(rawLogs.processingLeaseUntil), lt(rawLogs.processingLeaseUntil, options.now)),
      ),
    )
    .orderBy(asc(rawLogs.capturedAt))
    .limit(options.limit);
}

/** Count of raw logs awaiting extraction (for the pending badge). */
export async function pendingCount(db: ClientDb): Promise<number> {
  const [row] = await db
    .select({ value: count() })
    .from(rawLogs)
    .where(and(live(rawLogs), eq(rawLogs.status, 'pending_llm')));
  return row?.value ?? 0;
}
