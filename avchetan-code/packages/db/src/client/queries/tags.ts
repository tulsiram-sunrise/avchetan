import { and, asc, count, desc, eq, inArray, like, or } from 'drizzle-orm';
import { activities, entityTags, tags } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';

/** What carries a tag or any tag nested under it. */
export async function tagTargets(db: ClientDb, path: string) {
  return db
    .select({ targetType: entityTags.targetType, targetId: entityTags.targetId })
    .from(entityTags)
    .innerJoin(tags, eq(tags.id, entityTags.tagId))
    .where(
      and(live(entityTags), live(tags), or(eq(tags.path, path), like(tags.path, `${path}/%`))),
    );
}

/**
 * Entries with every word of `text` (each as the start of a word), newest first, from the local
 * search index (ADR-0029).
 */

/** How often each tag is on these entries and activities, most used first. */
export async function tagCounts(
  db: ClientDb,
  targets: { rawLogIds: readonly string[]; activityIds: readonly string[] },
): Promise<{ path: string; count: number }[]> {
  const onTargets = or(
    targets.rawLogIds.length > 0
      ? and(
          eq(entityTags.targetType, 'raw_log'),
          inArray(entityTags.targetId, [...targets.rawLogIds]),
        )
      : undefined,
    targets.activityIds.length > 0
      ? and(
          eq(entityTags.targetType, 'activity'),
          inArray(entityTags.targetId, [...targets.activityIds]),
        )
      : undefined,
  );
  if (!onTargets) return [];
  const rows = await db
    .select({ path: tags.path, value: count() })
    .from(entityTags)
    .innerJoin(tags, eq(tags.id, entityTags.tagId))
    .where(and(live(entityTags), live(tags), onTargets))
    .groupBy(tags.path)
    .orderBy(desc(count()), asc(tags.path));
  return rows.map((row) => ({ path: row.path, count: row.value }));
}

/** The tag paths on each of these entries and activities (docs/product/weekly-review.md). */
export async function tagPathsOf(
  db: ClientDb,
  targets: { rawLogIds: readonly string[]; activityIds: readonly string[] },
): Promise<Map<string, string[]>> {
  const paths = new Map<string, string[]>();
  const onTargets = or(
    targets.rawLogIds.length > 0
      ? and(
          eq(entityTags.targetType, 'raw_log'),
          inArray(entityTags.targetId, [...targets.rawLogIds]),
        )
      : undefined,
    targets.activityIds.length > 0
      ? and(
          eq(entityTags.targetType, 'activity'),
          inArray(entityTags.targetId, [...targets.activityIds]),
        )
      : undefined,
  );
  if (!onTargets) return paths;
  const rows = await db
    .select({ targetId: entityTags.targetId, path: tags.path })
    .from(entityTags)
    .innerJoin(tags, eq(tags.id, entityTags.tagId))
    .where(and(live(entityTags), live(tags), onTargets));
  for (const row of rows) paths.set(row.targetId, [...(paths.get(row.targetId) ?? []), row.path]);
  return paths;
}

/**
 * Each entry's tag paths, its own and those on activities organized from it, sorted and without
 * repeats: the chips under an entry. Entries with no tags are left out.
 */
export async function entryTagPaths(
  db: ClientDb,
  rawLogIds: readonly string[],
): Promise<Map<string, string[]>> {
  if (rawLogIds.length === 0) return new Map();
  const children = await db
    .select({ id: activities.id, rawLogId: activities.rawLogId })
    .from(activities)
    .where(and(live(activities), inArray(activities.rawLogId, [...rawLogIds])));
  const paths = await tagPathsOf(db, {
    rawLogIds,
    activityIds: children.map((child) => child.id),
  });
  const byEntry = new Map<string, Set<string>>();
  const add = (entryId: string, list: readonly string[] | undefined) => {
    for (const path of list ?? [])
      byEntry.set(entryId, (byEntry.get(entryId) ?? new Set()).add(path));
  };
  for (const id of rawLogIds) add(id, paths.get(id));
  for (const child of children) if (child.rawLogId) add(child.rawLogId, paths.get(child.id));
  return new Map([...byEntry].map(([id, set]) => [id, [...set].sort()]));
}
