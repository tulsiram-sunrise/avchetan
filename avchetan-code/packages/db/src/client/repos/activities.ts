import { isValidLocalDate, ValidationError } from '@avchetan/shared';
import { and, count, desc, eq } from 'drizzle-orm';
import { normalizeMetrics } from '../../metrics/metrics';
import type { RowOrigin } from '../../schema/enums';
import { activities } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import {
  getById,
  insertSynced,
  live,
  type RepoDeps,
  type Row,
  type RowPatch,
  softDeleteSynced,
  updateSynced,
  upsertSynced,
} from '../synced';
import { softDeleteLinksTo } from './cascade';
import { recordCorrection } from './corrections';

export type Activity = Row<typeof activities>;

export type NewActivity = {
  categoryId: string;
  title: string;
  loggedDate: string;
  metrics?: Record<string, unknown>;
  notes?: string | null;
  projectId?: string | null;
  occurredAt?: string | null;
  rawLogId?: string | null;
  origin?: Extract<RowOrigin, 'user' | 'system'>;
};

/** Fields a user may edit by hand. */
export type ActivityEdit = Pick<
  RowPatch<typeof activities>,
  'categoryId' | 'title' | 'notes' | 'metrics' | 'loggedDate' | 'occurredAt' | 'projectId'
>;

function validate(title: string | undefined, loggedDate: string | undefined) {
  if (title !== undefined && !title.trim()) {
    throw new ValidationError('invalid_title', 'Title is empty');
  }
  if (loggedDate !== undefined && !isValidLocalDate(loggedDate)) {
    throw new ValidationError('invalid_date', 'Invalid date', { details: { loggedDate } });
  }
}

export function activitiesRepo(deps: RepoDeps) {
  const repo = {
    /** Manually created (or system) activity. Extraction writes go through `@avchetan/core`. */
    /** The category most of a project's activities are in, if it has any. */
    async usualCategoryOf(db: ClientDb, projectId: string): Promise<string | null> {
      const row = await db
        .select({ categoryId: activities.categoryId, uses: count() })
        .from(activities)
        .where(and(live(activities), eq(activities.projectId, projectId)))
        .groupBy(activities.categoryId)
        .orderBy(desc(count()), activities.categoryId)
        .get();
      return row?.categoryId ?? null;
    },

    create(tx: Tx, input: NewActivity): Promise<Activity> {
      validate(input.title, input.loggedDate);
      return insertSynced(tx, deps, activities, {
        categoryId: input.categoryId,
        title: input.title.trim(),
        loggedDate: input.loggedDate,
        metrics: input.metrics ?? {},
        notes: input.notes ?? null,
        projectId: input.projectId ?? null,
        occurredAt: input.occurredAt ?? null,
        rawLogId: input.rawLogId ?? null,
        origin: input.origin ?? 'user',
        isUserEdited: false,
        ordinal: null,
      });
    },

    /** A hand edit: marks extracted rows as user-edited so re-extraction won't overwrite them. */
    async editByUser(tx: Tx, id: string, edit: ActivityEdit): Promise<Activity> {
      validate(edit.title, edit.loggedDate);
      const current = await getById(tx, activities, id);
      const changes = {
        ...edit,
        ...(edit.title !== undefined ? { title: edit.title.trim() } : {}),
        // A hand edit is normalized like the model's: `30 min` → `duration_min: 30`.
        ...(edit.metrics != null ? { metrics: normalizeMetrics(edit.metrics).metrics } : {}),
      };
      await recordCorrection(tx, deps, 'activity', current, changes);
      return updateSynced(tx, deps, activities, id, {
        ...changes,
        isUserEdited: current?.origin === 'extraction' ? true : (current?.isUserEdited ?? false),
      });
    },

    /**
     * A delete the user asked for. An extracted activity is marked user-edited first, so it counts
     * as a correction ("not an activity") and re-extraction won't bring it back (ADR-0027).
     */
    async deleteByUser(tx: Tx, id: string): Promise<void> {
      const current = await getById(tx, activities, id);
      if (!current || current.deletedAt) return;
      if (current.origin === 'extraction') {
        await recordCorrection(tx, deps, 'activity', current, 'deleted');
        await updateSynced(tx, deps, activities, id, { isUserEdited: true });
      }
      await repo.softDelete(tx, id);
    },

    /**
     * A system row with a derived ID (the daily brief): inserted, or replaced and brought back
     * if it was deleted, so every device that makes it converges on one row.
     */
    saveSystem(tx: Tx, input: Omit<NewActivity, 'origin' | 'rawLogId'> & { id: string }) {
      validate(input.title, input.loggedDate);
      return upsertSynced(tx, deps, activities, {
        id: input.id,
        categoryId: input.categoryId,
        title: input.title.trim(),
        loggedDate: input.loggedDate,
        metrics: input.metrics ?? {},
        notes: input.notes ?? null,
        projectId: input.projectId ?? null,
        occurredAt: input.occurredAt ?? null,
        rawLogId: null,
        origin: 'system',
        isUserEdited: false,
        ordinal: null,
      });
    },

    async softDelete(tx: Tx, id: string): Promise<void> {
      await softDeleteLinksTo(tx, deps, 'activity', [id]);
      await softDeleteSynced(tx, deps, activities, [id]);
    },
  };
  return repo;
}
