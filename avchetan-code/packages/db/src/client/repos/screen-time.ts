import { derivedId, isUtcInstant, isValidLocalDate, ValidationError } from '@avchetan/shared';
import { and, asc, eq, gte, inArray, isNull, lte, sql } from 'drizzle-orm';
import { z } from 'zod';
import { focusBlocks, screenBuckets, screenIgnoredApps } from '../../schema/sqlite/tables';
import { chunks, MAX_BOUND } from '../chunks';
import type { ClientDb, Tx } from '../database';
import {
  getById,
  insertSynced,
  live,
  type RepoDeps,
  type Row,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';

/**
 * Screen time (ADR-0038, docs/product/screen-time.md#5-data-model). The recording device adds
 * time to its hourly buckets: a write adds to the stored seconds and visits, never replaces them,
 * so a restart (whose buffer starts empty) can't overwrite the hour's earlier time.
 */
export type ScreenBucket = Row<typeof screenBuckets>;
export type FocusBlock = Row<typeof focusBlocks>;
export type ScreenIgnoredApp = Row<typeof screenIgnoredApps>;

const localDateSchema = z.string().refine(isValidLocalDate, 'Expected YYYY-MM-DD');
const instantSchema = z.string().refine(isUtcInstant, 'Expected a UTC instant');
const seconds = z.int().nonnegative();
const appSchema = z.string().trim().min(1).max(260);

/** Time to add to one hour of one app and project, from one write. */
export const screenTimeAddSchema = z.object({
  loggedDate: localDateSchema,
  hour: z.int().min(0).max(23),
  app: appSchema,
  appName: z.string().trim().min(1).max(260),
  projectId: z.uuid().nullable(),
  /** The folder, solution or design file an editor's title named (ADR-0039). */
  contextName: z.string().trim().min(1).max(60).nullish(),
  tagPaths: z.array(z.string()),
  activeSec: seconds,
  switchCount: seconds,
  /** The longest unbroken visit in this hour that this write saw. */
  maxStreakSec: seconds,
});
export type ScreenTimeAdd = z.infer<typeof screenTimeAddSchema>;

/** A focus block as found so far; it may grow at the next write. */
export const focusBlockFieldsSchema = z
  .object({
    loggedDate: localDateSchema,
    startedAt: instantSchema,
    endedAt: instantSchema,
    activeSec: seconds,
    projectId: z.uuid().nullable(),
    app: appSchema.nullable(),
  })
  .refine((block) => block.startedAt <= block.endedAt, 'A focus block ends after it starts');
export type FocusBlockFields = z.infer<typeof focusBlockFieldsSchema>;

/** Unassigned time in one app (or one of its names): dates `from`–`to`, hours before `before`. */
const unassignedRangeSchema = z.object({
  app: appSchema,
  /** Only the hours with this context name (ADR-0039); left out, every hour of the app. */
  contextName: z.string().trim().min(1).max(60).nullish(),
  from: localDateSchema,
  to: localDateSchema,
  before: z.object({ loggedDate: localDateSchema, hour: z.int().min(0).max(24) }),
});
export type UnassignedRange = z.infer<typeof unassignedRangeSchema>;

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError('invalid_screen_time', 'Screen time that can’t be stored', {
      details: { issues: parsed.error.issues.length },
    });
  }
  return parsed.data;
}

/** Windows file names ignore case, so `code.exe` and `Code.exe` are one app. */
const appKey = (app: string) => app.trim().toLowerCase();

/** The context name joins the ID only when there is one, so v0.8.0's rows keep theirs (ADR-0039). */
export const screenBucketId = (
  deviceId: string,
  loggedDate: string,
  hour: number,
  app: string,
  projectId: string | null,
  contextName: string | null = null,
) => {
  const name = contextName?.trim().toLowerCase();
  return name
    ? derivedId('screen_bucket', deviceId, loggedDate, hour, appKey(app), projectId ?? 'none', name)
    : derivedId('screen_bucket', deviceId, loggedDate, hour, appKey(app), projectId ?? 'none');
};

export const focusBlockId = (deviceId: string, startedAt: string) =>
  derivedId('focus_block', deviceId, startedAt);

export const screenIgnoredAppId = (app: string) => derivedId('screen_ignored_app', appKey(app));

/**
 * Every device's time in `app` with no project, from `from` to `to`, in hours before
 * `before` (the current hour, which the PC is still adding to, never counts).
 */
async function findUnassigned(db: ClientDb, range: UnassignedRange): Promise<ScreenBucket[]> {
  const { app, contextName, from, to, before } = parse(unassignedRangeSchema, range);
  const rows = await db
    .select()
    .from(screenBuckets)
    .where(
      and(
        live(screenBuckets),
        isNull(screenBuckets.projectId),
        sql`lower(${screenBuckets.app}) = ${appKey(app)}`,
        contextName
          ? sql`lower(${screenBuckets.contextName}) = ${contextName.toLowerCase()}`
          : undefined,
        gte(screenBuckets.loggedDate, from),
        lte(screenBuckets.loggedDate, to),
      ),
    )
    .orderBy(asc(screenBuckets.loggedDate), asc(screenBuckets.hour));
  return rows.filter(
    (row) =>
      row.loggedDate < before.loggedDate ||
      (row.loggedDate === before.loggedDate && row.hour < before.hour),
  );
}

/**
 * Deletes buckets and blanks what they said (app, name, minutes, tags), in the same transaction: a
 * deleted row stays as a tombstone so the deletion syncs, but it no longer tells which app was
 * used or for how long. A bucket that gets time again is written in full (`addTime`).
 */
async function deleteBuckets(tx: Tx, deps: RepoDeps, ids: readonly string[]): Promise<string[]> {
  const deleted: string[] = [];
  // In runs: *Everything* can be a year of hours, past what one statement may bind.
  for (const run of chunks(ids, MAX_BOUND)) {
    const done = await softDeleteSynced(tx, deps, screenBuckets, run);
    if (done.length === 0) continue;
    await tx
      .update(screenBuckets)
      .set({
        app: '',
        appName: '',
        contextName: null,
        tagPaths: [],
        activeSec: 0,
        switchCount: 0,
        maxStreakSec: 0,
      })
      .where(inArray(screenBuckets.id, done));
    deleted.push(...done);
  }
  return deleted;
}

/** Deletes focus blocks and blanks their app and length; a deleted block never comes back. */
async function deleteFocusBlocks(
  tx: Tx,
  deps: RepoDeps,
  ids: readonly string[],
): Promise<string[]> {
  const deleted: string[] = [];
  for (const run of chunks(ids, MAX_BOUND)) {
    const done = await softDeleteSynced(tx, deps, focusBlocks, run);
    if (done.length === 0) continue;
    await tx
      .update(focusBlocks)
      .set({ app: null, activeSec: 0 })
      .where(inArray(focusBlocks.id, done));
    deleted.push(...done);
  }
  return deleted;
}

export function screenTimeRepo(deps: RepoDeps) {
  return {
    /**
     * Adds one write's time to this device's buckets. A live bucket gains the seconds and
     * visits and keeps the longer streak; a deleted one starts again at what this write brings,
     * so deleted time never comes back.
     */
    async addTime(tx: Tx, parts: readonly ScreenTimeAdd[]): Promise<ScreenBucket[]> {
      const saved: ScreenBucket[] = [];
      for (const raw of parts) {
        const part = parse(screenTimeAddSchema, raw);
        const id = screenBucketId(
          deps.deviceId,
          part.loggedDate,
          part.hour,
          part.app,
          part.projectId,
          part.contextName,
        );
        const fields = {
          ...part,
          app: part.app.trim(),
          appName: part.appName.trim(),
          contextName: part.contextName?.trim() || null,
        };
        const existing = await getById(tx, screenBuckets, id);
        if (!existing) {
          saved.push(
            await insertSynced(tx, deps, screenBuckets, {
              ...fields,
              id,
              deviceId: deps.deviceId,
            }),
          );
        } else if (existing.deletedAt) {
          // Starts again from this write; upsert clears `deleted_at`.
          saved.push(
            await upsertSynced(tx, deps, screenBuckets, {
              ...fields,
              id,
              deviceId: deps.deviceId,
            }),
          );
        } else {
          saved.push(
            await updateSynced(tx, deps, screenBuckets, id, {
              appName: fields.appName,
              tagPaths: [...new Set([...existing.tagPaths, ...fields.tagPaths])],
              activeSec: existing.activeSec + fields.activeSec,
              switchCount: existing.switchCount + fields.switchCount,
              maxStreakSec: Math.max(existing.maxStreakSec, fields.maxStreakSec),
            }),
          );
        }
      }
      return saved;
    },

    /**
     * Saves a focus block found on this device. The same start is the same block: a later write
     * only makes it longer. A block deleted by the person stays deleted.
     */
    async saveFocusBlock(tx: Tx, raw: FocusBlockFields): Promise<FocusBlock> {
      const block = parse(focusBlockFieldsSchema, raw);
      const id = focusBlockId(deps.deviceId, block.startedAt);
      const existing = await getById(tx, focusBlocks, id);
      if (!existing) {
        return insertSynced(tx, deps, focusBlocks, {
          ...block,
          id,
          deviceId: deps.deviceId,
          activityId: null,
        });
      }
      if (existing.deletedAt) return existing;
      // biome-ignore lint/complexity/useMathMinMax: ISO instants are strings; Math.max gives NaN.
      const endedAt = block.endedAt > existing.endedAt ? block.endedAt : existing.endedAt;
      const activeSec = Math.max(existing.activeSec, block.activeSec);
      if (endedAt === existing.endedAt && activeSec === existing.activeSec) return existing;
      return updateSynced(tx, deps, focusBlocks, id, { endedAt, activeSec });
    },

    /** Every device's buckets from `from` to `to` (local dates, both included). */
    listBuckets(db: ClientDb, from: string, to: string): Promise<ScreenBucket[]> {
      return db
        .select()
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, from),
            lte(screenBuckets.loggedDate, to),
          ),
        )
        .orderBy(asc(screenBuckets.loggedDate), asc(screenBuckets.hour), asc(screenBuckets.app));
    },

    /**
     * Every device's seconds per day from `from` to `to`, with the seconds in hours from
     * `eveningFrom` and before `morningUntil` apart, for late time (trends and patterns).
     */
    async dailyTotals(
      db: ClientDb,
      range: { from: string; to: string; eveningFrom: number; morningUntil: number },
    ): Promise<
      { loggedDate: string; activeSec: number; eveningSec: number; morningSec: number }[]
    > {
      const rows = await db
        .select({
          loggedDate: screenBuckets.loggedDate,
          activeSec: sql<number>`sum(${screenBuckets.activeSec})`,
          eveningSec: sql<number>`sum(case when ${screenBuckets.hour} >= ${range.eveningFrom} then ${screenBuckets.activeSec} else 0 end)`,
          morningSec: sql<number>`sum(case when ${screenBuckets.hour} < ${range.morningUntil} then ${screenBuckets.activeSec} else 0 end)`,
        })
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, range.from),
            lte(screenBuckets.loggedDate, range.to),
          ),
        )
        .groupBy(screenBuckets.loggedDate)
        .orderBy(asc(screenBuckets.loggedDate));
      return rows.map((row) => ({
        loggedDate: row.loggedDate,
        activeSec: Number(row.activeSec),
        eveningSec: Number(row.eveningSec),
        morningSec: Number(row.morningSec),
      }));
    },

    /** Every device's seconds on a project, in all and from `since` (a local date) on. */
    async projectSeconds(
      db: ClientDb,
      projectId: string,
      since: string,
    ): Promise<{ allSec: number; sinceSec: number }> {
      const row = await db
        .select({
          allSec: sql<number>`coalesce(sum(${screenBuckets.activeSec}), 0)`,
          sinceSec: sql<number>`coalesce(sum(case when ${screenBuckets.loggedDate} >= ${since} then ${screenBuckets.activeSec} else 0 end), 0)`,
        })
        .from(screenBuckets)
        .where(and(live(screenBuckets), eq(screenBuckets.projectId, projectId)))
        .get();
      return { allSec: Number(row?.allSec ?? 0), sinceSec: Number(row?.sinceSec ?? 0) };
    },

    /** Every device's focus blocks that started from `from` to `to`, oldest first. */
    listFocusBlocks(db: ClientDb, from: string, to: string): Promise<FocusBlock[]> {
      return db
        .select()
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            gte(focusBlocks.loggedDate, from),
            lte(focusBlocks.loggedDate, to),
          ),
        )
        .orderBy(asc(focusBlocks.startedAt));
    },

    /**
     * Deletes every device's screen time from `from` to `to` (local dates, both included):
     * buckets and focus blocks are soft-deleted, and the deletion syncs.
     */
    async deleteDays(
      tx: Tx,
      from: string,
      to: string,
    ): Promise<{ buckets: number; focusBlocks: number }> {
      parse(z.object({ from: localDateSchema, to: localDateSchema }), { from, to });
      const buckets = await tx
        .select({ id: screenBuckets.id })
        .from(screenBuckets)
        .where(
          and(
            live(screenBuckets),
            gte(screenBuckets.loggedDate, from),
            lte(screenBuckets.loggedDate, to),
          ),
        );
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            gte(focusBlocks.loggedDate, from),
            lte(focusBlocks.loggedDate, to),
          ),
        );
      const deletedBuckets = await deleteBuckets(
        tx,
        deps,
        buckets.map((row) => row.id),
      );
      const deletedBlocks = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return { buckets: deletedBuckets.length, focusBlocks: deletedBlocks.length };
    },

    /**
     * **Forget the last hour**: deletes this device's buckets for these local hours and its focus
     * blocks that ended after `since` (a UTC instant). Other devices' time stays.
     */
    async forgetOwn(
      tx: Tx,
      hours: readonly { loggedDate: string; hour: number }[],
      since: string,
    ): Promise<{ buckets: number; focusBlocks: number }> {
      parse(instantSchema, since);
      const bucketIds: string[] = [];
      for (const { loggedDate, hour } of hours) {
        const rows = await tx
          .select({ id: screenBuckets.id })
          .from(screenBuckets)
          .where(
            and(
              live(screenBuckets),
              eq(screenBuckets.deviceId, deps.deviceId),
              eq(screenBuckets.loggedDate, loggedDate),
              eq(screenBuckets.hour, hour),
            ),
          );
        bucketIds.push(...rows.map((row) => row.id));
      }
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            eq(focusBlocks.deviceId, deps.deviceId),
            gte(focusBlocks.endedAt, since),
          ),
        );
      const buckets = await deleteBuckets(tx, deps, bucketIds);
      const deleted = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return { buckets: buckets.length, focusBlocks: deleted.length };
    },

    /** A focus block by ID, deleted or not. */
    focusBlockById: (db: ClientDb, id: string) => getById(db, focusBlocks, id),

    /** Marks a focus block as logged (**Log as activity**), or clears it. */
    setFocusBlockActivity(tx: Tx, id: string, activityId: string | null): Promise<FocusBlock> {
      return updateSynced(tx, deps, focusBlocks, id, { activityId });
    },

    /**
     * **Ignore app**: deletes the app's past time on every device (case ignored), with the focus
     * blocks named after it. Blocks that follow a project stay: they hold other apps' time too.
     */
    async deleteApp(tx: Tx, app: string): Promise<{ buckets: number; focusBlocks: number }> {
      const key = appKey(parse(appSchema, app));
      const buckets = await tx
        .select({ id: screenBuckets.id })
        .from(screenBuckets)
        .where(and(live(screenBuckets), sql`lower(${screenBuckets.app}) = ${key}`));
      const blocks = await tx
        .select({ id: focusBlocks.id })
        .from(focusBlocks)
        .where(
          and(
            live(focusBlocks),
            isNull(focusBlocks.projectId),
            sql`lower(${focusBlocks.app}) = ${key}`,
          ),
        );
      const deletedBuckets = await deleteBuckets(
        tx,
        deps,
        buckets.map((row) => row.id),
      );
      const deletedBlocks = await deleteFocusBlocks(
        tx,
        deps,
        blocks.map((row) => row.id),
      );
      return { buckets: deletedBuckets.length, focusBlocks: deletedBlocks.length };
    },

    /** Unassigned time in an app, for the *last 7 days* offer. */
    unassigned: findUnassigned,

    /**
     * **Assign to project** for past time: adds each finished hour's unassigned time in `app` to
     * the same device's bucket for that project and soft-deletes the source, so no two devices
     * change one row's time. Returns the seconds moved.
     */
    async moveToProject(
      tx: Tx,
      range: UnassignedRange,
      projectId: string,
    ): Promise<{ buckets: number; activeSec: number }> {
      const target = parse(z.uuid(), projectId);
      const sources = await findUnassigned(tx, range);
      let activeSec = 0;
      for (const source of sources) {
        const id = screenBucketId(
          source.deviceId,
          source.loggedDate,
          source.hour,
          source.app,
          target,
          source.contextName,
        );
        const existing = await getById(tx, screenBuckets, id);
        if (existing && !existing.deletedAt) {
          await updateSynced(tx, deps, screenBuckets, id, {
            tagPaths: [...new Set([...existing.tagPaths, ...source.tagPaths])],
            activeSec: existing.activeSec + source.activeSec,
            switchCount: existing.switchCount + source.switchCount,
            maxStreakSec: Math.max(existing.maxStreakSec, source.maxStreakSec),
          });
        } else {
          await upsertSynced(tx, deps, screenBuckets, {
            id,
            deviceId: source.deviceId,
            loggedDate: source.loggedDate,
            hour: source.hour,
            app: source.app,
            appName: source.appName,
            projectId: target,
            contextName: source.contextName,
            tagPaths: source.tagPaths,
            activeSec: source.activeSec,
            switchCount: source.switchCount,
            maxStreakSec: source.maxStreakSec,
          });
        }
        activeSec += source.activeSec;
      }
      await deleteBuckets(
        tx,
        deps,
        sources.map((row) => row.id),
      );
      return { buckets: sources.length, activeSec };
    },

    /** The synced list of apps screen time doesn't record, by name. */
    listIgnoredApps(db: ClientDb): Promise<ScreenIgnoredApp[]> {
      return db
        .select()
        .from(screenIgnoredApps)
        .where(live(screenIgnoredApps))
        .orderBy(asc(screenIgnoredApps.appName));
    },

    /** Adds an app to the ignore list (again, if it was taken off). */
    ignoreApp(tx: Tx, app: string, appName: string): Promise<ScreenIgnoredApp> {
      const fields = parse(z.object({ app: appSchema, appName: appSchema }), { app, appName });
      return upsertSynced(tx, deps, screenIgnoredApps, {
        id: screenIgnoredAppId(fields.app),
        app: fields.app.trim(),
        appName: fields.appName.trim(),
      });
    },

    /** Takes an app off the ignore list; returns whether it was on it. */
    async unignoreApp(tx: Tx, app: string): Promise<boolean> {
      const deleted = await softDeleteSynced(tx, deps, screenIgnoredApps, [
        screenIgnoredAppId(app),
      ]);
      return deleted.length > 0;
    },

    /** Whether `app` is on the ignore list (case ignored). */
    async isIgnored(db: ClientDb, app: string): Promise<boolean> {
      const row = await db
        .select({ id: screenIgnoredApps.id })
        .from(screenIgnoredApps)
        .where(and(eq(screenIgnoredApps.id, screenIgnoredAppId(app)), live(screenIgnoredApps)))
        .get();
      return row !== undefined;
    },
  };
}
