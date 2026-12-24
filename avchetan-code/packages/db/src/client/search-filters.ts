import { addDays, type LocalDate, startOfDay, type TimeZone } from '@avchetan/shared';
import {
  and,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  like,
  lt,
  lte,
  or,
  type SQL,
  sql,
} from 'drizzle-orm';
import type { LinkTargetType } from '../schema/enums';
import {
  activities,
  entityMentions,
  entityTags,
  rawLogs,
  tags,
  tasks,
} from '../schema/sqlite/tables';
import type { ClientDb } from './database';
import type { DataScope } from './privacy';
import type { RawLog } from './repos/raw-logs';
import { live } from './synced';

/** Narrowing a search or a list by dates, tag, category, project and person (search.ts). */

/**
 * Narrows a search (docs/product/finding-and-using-data.md#1-plain-search). All optional; every
 * one given must hold. An entry matches a tag, category, project or person when it or anything
 * organized from it carries it; a task when it or its entry does.
 */
export type SearchFilters = SearchDates & {
  /** The tag or any tag nested under it (`health` takes `health/knee`). */
  tagPath?: string | undefined;
  categoryId?: string | undefined;
  projectId?: string | undefined;
  personId?: string | undefined;
};

/**
 * Inclusive local dates. An entry's date is the day it was typed in `timeZone`; a task's is its
 * due date, or the day it was made when it has none. A range needs the zone: a day starts at a
 * different instant in each one, and UTC would be wrong for most users.
 */
type SearchDates =
  | { from?: undefined; to?: undefined; timeZone?: TimeZone | undefined }
  | { from?: LocalDate | undefined; to?: LocalDate | undefined; timeZone: TimeZone };

export type SearchOptions = DataScope & {
  text: string;
  limit: number;
  /** Rows to skip, for "Show more". */
  offset?: number;
  filters?: SearchFilters | undefined;
  /**
   * Only entries that may belong to these inclusive local dates (Ask): typed within the range in
   * some time zone, or with an activity dated in it. A superset: the caller checks each entry's
   * own date, but the row limit now applies after the dates, not before.
   */
  around?: { from?: LocalDate | undefined; to?: LocalDate | undefined } | undefined;
};

const HOUR_MS = 3_600_000;

/**
 * Instants holding every entry typed on these local dates in any time zone: zones run from
 * 14 hours ahead of UTC to 12 behind. `laterDays` widens the end, for entries written a few
 * days after what they tell.
 */
export function aroundInstants(
  around: { from?: LocalDate | undefined; to?: LocalDate | undefined },
  laterDays = 0,
): { start: string | undefined; end: string | undefined } {
  const at = (day: LocalDate, hours: number) =>
    new Date(Date.parse(`${day}T00:00:00.000Z`) + hours * HOUR_MS).toISOString();
  return {
    start: around.from ? at(around.from, -14) : undefined,
    end: around.to ? at(addDays(around.to, 1 + laterDays), 12) : undefined,
  };
}

/** Entries that may belong to the dates: see `SearchOptions.around`. */
export function aroundCondition(db: ClientDb, around: SearchOptions['around']): SQL | undefined {
  if (!around?.from && !around?.to) return undefined;
  const { start, end } = aroundInstants(around);
  const datedIn = db
    .select({ id: sql<string>`${activities.rawLogId}` })
    .from(activities)
    .where(
      and(
        live(activities),
        isNotNull(activities.rawLogId),
        around.from ? gte(activities.loggedDate, around.from) : undefined,
        around.to ? lte(activities.loggedDate, around.to) : undefined,
      ),
    );
  return or(
    and(
      start ? gte(rawLogs.capturedAt, start) : undefined,
      end ? lt(rawLogs.capturedAt, end) : undefined,
    ),
    inArray(rawLogs.id, datedIn),
  );
}

/** Whether any filter is set. */
export function hasFilters(filters: SearchFilters | undefined): boolean {
  return Boolean(
    filters &&
      (filters.from ||
        filters.to ||
        filters.tagPath ||
        filters.categoryId ||
        filters.projectId ||
        filters.personId),
  );
}

/** `[start, end)` instants for the filters' inclusive local date range. */
export function instantRange(filters: SearchFilters | undefined): {
  start: string | undefined;
  end: string | undefined;
} {
  if (!filters?.from && !filters?.to) return { start: undefined, end: undefined };
  const zone = filters.timeZone;
  // The type requires the zone with a date; this guards JavaScript callers.
  if (!zone) throw new TypeError('A search date range needs a time zone');
  return {
    start: filters.from ? startOfDay(filters.from, zone) : undefined,
    end: filters.to ? startOfDay(addDays(filters.to, 1), zone) : undefined,
  };
}

/** IDs of rows of `type` carrying the tag or one nested under it. */
export const taggedIds = (db: ClientDb, type: LinkTargetType, path: string) =>
  db
    .select({ id: entityTags.targetId })
    .from(entityTags)
    .innerJoin(tags, eq(tags.id, entityTags.tagId))
    .where(
      and(
        live(entityTags),
        live(tags),
        eq(entityTags.targetType, type),
        or(eq(tags.path, path), like(tags.path, `${path}/%`)),
      ),
    );

/** IDs of rows of `type` that mention the person. */
const mentionedIds = (db: ClientDb, type: LinkTargetType, personId: string) =>
  db
    .select({ id: entityMentions.targetId })
    .from(entityMentions)
    .where(
      and(
        live(entityMentions),
        eq(entityMentions.targetType, type),
        eq(entityMentions.entityId, personId),
      ),
    );

/** Entries with a live activity or task organized from them that meets the condition. */
function entriesWithItem(
  db: ClientDb,
  activityWhere: SQL | undefined,
  taskWhere: SQL | undefined,
): SQL | undefined {
  const fromActivities = db
    .select({ id: sql<string>`${activities.rawLogId}` })
    .from(activities)
    .where(and(live(activities), isNotNull(activities.rawLogId), activityWhere));
  const fromTasks = db
    .select({ id: sql<string>`${tasks.rawLogId}` })
    .from(tasks)
    .where(and(live(tasks), isNotNull(tasks.rawLogId), taskWhere));
  return or(inArray(rawLogs.id, fromActivities), inArray(rawLogs.id, fromTasks));
}

/** Conditions on `raw_logs` for the filters. */
export function entryFilters(db: ClientDb, filters: SearchFilters | undefined): SQL | undefined {
  if (!filters) return undefined;
  const { start, end } = instantRange(filters);
  const { tagPath, categoryId, projectId, personId } = filters;
  return and(
    start ? gte(rawLogs.capturedAt, start) : undefined,
    end ? lt(rawLogs.capturedAt, end) : undefined,
    tagPath
      ? or(
          inArray(rawLogs.id, taggedIds(db, 'raw_log', tagPath)),
          entriesWithItem(
            db,
            inArray(activities.id, taggedIds(db, 'activity', tagPath)),
            inArray(tasks.id, taggedIds(db, 'task', tagPath)),
          ),
        )
      : undefined,
    categoryId
      ? entriesWithItem(db, eq(activities.categoryId, categoryId), eq(tasks.categoryId, categoryId))
      : undefined,
    projectId
      ? entriesWithItem(db, eq(activities.projectId, projectId), eq(tasks.projectId, projectId))
      : undefined,
    personId
      ? or(
          inArray(rawLogs.id, mentionedIds(db, 'raw_log', personId)),
          entriesWithItem(
            db,
            inArray(activities.id, mentionedIds(db, 'activity', personId)),
            inArray(tasks.id, mentionedIds(db, 'task', personId)),
          ),
        )
      : undefined,
  );
}

/** Conditions on `tasks` for the filters. */
export function taskFilters(db: ClientDb, filters: SearchFilters | undefined): SQL | undefined {
  if (!filters) return undefined;
  const { start, end } = instantRange(filters);
  const { from, to, tagPath, categoryId, projectId, personId } = filters;
  const entry = sql<string>`${tasks.rawLogId}`;
  return and(
    from || to
      ? or(
          and(
            isNotNull(tasks.dueDate),
            from ? gte(tasks.dueDate, from) : undefined,
            to ? lte(tasks.dueDate, to) : undefined,
          ),
          and(
            isNull(tasks.dueDate),
            start ? gte(tasks.createdAt, start) : undefined,
            end ? lt(tasks.createdAt, end) : undefined,
          ),
        )
      : undefined,
    tagPath
      ? or(
          inArray(tasks.id, taggedIds(db, 'task', tagPath)),
          and(isNotNull(tasks.rawLogId), inArray(entry, taggedIds(db, 'raw_log', tagPath))),
        )
      : undefined,
    categoryId ? eq(tasks.categoryId, categoryId) : undefined,
    projectId ? eq(tasks.projectId, projectId) : undefined,
    personId
      ? or(
          inArray(tasks.id, mentionedIds(db, 'task', personId)),
          and(isNotNull(tasks.rawLogId), inArray(entry, mentionedIds(db, 'raw_log', personId))),
        )
      : undefined,
  );
}

/**
 * Of these entries (the hub's meaning matches), the live ones in scope that pass the filters,
 * in the order given.
 */
export async function filterLogs(
  db: ClientDb,
  ids: readonly string[],
  options: DataScope & { filters?: SearchFilters | undefined },
): Promise<RawLog[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(rawLogs)
    .where(
      and(
        inArray(rawLogs.id, [...ids]),
        live(rawLogs),
        options.includePrivate ? undefined : eq(rawLogs.privacy, 'normal'),
        entryFilters(db, options.filters),
      ),
    );
  const order = new Map(ids.map((id, index) => [id, index]));
  return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
}
