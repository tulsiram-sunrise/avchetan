import { z } from 'zod';
import { focusBlocks, screenBuckets, screenIgnoredApps } from '../../schema/sqlite/tables';
import type { Tx } from '../database';
import {
  getById,
  insertSynced,
  type RepoDeps,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';
import { screenTimeFold } from './screen-time-fold';
import { deleteBuckets, screenTimeForget } from './screen-time-forget';
import { findUnassigned, screenTimeReads } from './screen-time-reads';
import {
  appSchema,
  type FocusBlock,
  type FocusBlockFields,
  focusBlockFieldsSchema,
  focusBlockId,
  parse,
  type ScreenBucket,
  type ScreenIgnoredApp,
  type ScreenTimeAdd,
  screenBucketId,
  screenIgnoredAppId,
  screenTimeAddSchema,
  type UnassignedRange,
} from './screen-time-schema';

export {
  type FocusBlock,
  type FocusBlockFields,
  focusBlockFieldsSchema,
  focusBlockId,
  isHourRow,
  latePartsOf,
  type ScreenBucket,
  type ScreenDay,
  type ScreenIgnoredApp,
  type ScreenTimeAdd,
  type ScreenTimeRow,
  screenBucketId,
  screenDayId,
  screenIgnoredAppId,
  screenTimeAddSchema,
  type UnassignedRange,
} from './screen-time-schema';

/**
 * Screen time (ADR-0038, docs/product/screen-time.md#5-data-model). The recording device adds
 * time to its hourly buckets: a write adds to the stored seconds and visits, never replaces them,
 * so a restart (whose buffer starts empty) can't overwrite the hour's earlier time.
 */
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

    /** Marks a focus block as logged (**Log as activity**), or clears it. */
    setFocusBlockActivity(tx: Tx, id: string, activityId: string | null): Promise<FocusBlock> {
      return updateSynced(tx, deps, focusBlocks, id, { activityId });
    },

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

    ...screenTimeReads(),
    ...screenTimeForget(deps),
    ...screenTimeFold(deps),
  };
}
