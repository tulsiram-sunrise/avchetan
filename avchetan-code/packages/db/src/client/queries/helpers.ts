import { and, eq, ne } from 'drizzle-orm';
import { activities, entities, entityMentions } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import { live } from '../synced';

/** Shared by the query files; not part of `store.queries`. */

/**
 * Activities that come from entries or the user. System rows (the daily brief, later the weekly
 * review) are about the day, not part of it, so they never count as one of its activities.
 */
export const notSystem = () => ne(activities.origin, 'system');

/** IDs of tasks linked to a live person as `owed_by`: you wait on them for it. */
export function waitingOnSomeone(db: ClientDb) {
  return db
    .select({ id: entityMentions.targetId })
    .from(entityMentions)
    .innerJoin(entities, eq(entities.id, entityMentions.entityId))
    .where(
      and(
        live(entityMentions),
        live(entities),
        eq(entityMentions.targetType, 'task'),
        eq(entityMentions.role, 'owed_by'),
      ),
    );
}
