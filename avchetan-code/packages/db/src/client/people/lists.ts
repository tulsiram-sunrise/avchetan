import type { LocalDate } from '@avchetan/shared';
import { and, eq, inArray, or } from 'drizzle-orm';
import type { EntityKind } from '../../schema/enums';
import { activities, entities, entityMentions, tasks } from '../../schema/sqlite/tables';
import type { ClientDb } from '../database';
import type { DataScope } from '../privacy';
import { isUnnamedPerson, normalizeEntityName } from '../repos/entities';
import { matchingEntityIds } from '../search';
import { live } from '../synced';
import { maxDay } from './facts';
import { type EntitySummary, type PersonSummary, summarize, summarizeInSql } from './summary';

/** Lists and searches of people and things (People, search, the entries they appear in). */

/**
 * People with at least one mention. Open promises first (overdue on top), then the most
 * recently seen.
 */
export async function listPeople(
  db: ClientDb,
  options: DataScope & { today: LocalDate },
): Promise<PersonSummary[]> {
  const people = await db
    .select()
    .from(entities)
    .where(and(live(entities), eq(entities.kind, 'person')));
  // Stored before extraction dropped them (`isUnnamedPerson`).
  const summaries = await summarizeInSql(
    db,
    people.filter((entity) => !isUnnamedPerson(entity)),
    options,
  );
  const recent = (s: PersonSummary) => maxDay(s.lastSeen, s.lastMentioned) ?? '';
  return summaries.sort(
    (a, b) =>
      Number(b.overdue > 0) - Number(a.overdue > 0) ||
      Number(b.youOwe + b.waitingOn > 0) - Number(a.youOwe + a.waitingOn > 0) ||
      recent(b).localeCompare(recent(a)) ||
      a.entity.name.localeCompare(b.entity.name),
  );
}

/**
 * People whose name or an alias has every word typed (each as the start of a word), most
 * recently mentioned first. Like the People page, only people with a mention in `scope`.
 */
export async function searchPeople(
  db: ClientDb,
  options: DataScope & { text: string; today: LocalDate; limit: number },
): Promise<PersonSummary[]> {
  const ids = await matchingEntityIds(db, options.text);
  if (ids.length === 0) return [];
  const people = await db
    .select()
    .from(entities)
    .where(and(live(entities), eq(entities.kind, 'person'), inArray(entities.id, ids)));
  const summaries = await summarizeInSql(
    db,
    people.filter((entity) => !isUnnamedPerson(entity)),
    options,
  );
  return summaries
    .sort(
      (a, b) =>
        (maxDay(b.lastSeen, b.lastMentioned) ?? '').localeCompare(
          maxDay(a.lastSeen, a.lastMentioned) ?? '',
        ) || a.entity.name.localeCompare(b.entity.name),
    )
    .slice(0, options.limit);
}

/**
 * Entities matching a name or alias (substring, ignoring case and accents), for Ask. With no
 * name, the most recently mentioned ones.
 */
export async function findEntities(
  db: ClientDb,
  options: DataScope & {
    today: LocalDate;
    name?: string | undefined;
    kind?: EntityKind | undefined;
    /** Only these entities (e.g. the people in some entries). */
    ids?: readonly string[] | undefined;
    limit: number;
  },
): Promise<EntitySummary[]> {
  const rows = await db
    .select()
    .from(entities)
    .where(
      and(
        live(entities),
        options.kind ? eq(entities.kind, options.kind) : undefined,
        options.ids ? inArray(entities.id, [...options.ids]) : undefined,
      ),
    );
  const needle = options.name ? normalizeEntityName(options.name) : '';
  const matching = needle
    ? rows.filter((entity) =>
        [entity.normalizedName, ...entity.aliases.map(normalizeEntityName)].some((name) =>
          name.includes(needle),
        ),
      )
    : rows;
  const summaries = await summarize(db, matching, options);
  return summaries
    .sort((a, b) => (b.lastMentioned ?? '').localeCompare(a.lastMentioned ?? ''))
    .slice(0, options.limit);
}

/** Entities mentioned in these entries (or in what was organized from them). */
export async function entitiesInLogs(
  db: ClientDb,
  rawLogIds: readonly string[],
): Promise<string[]> {
  if (rawLogIds.length === 0) return [];
  const ids = [...rawLogIds];
  // Only live items: a mention on a deleted activity or task no longer links the person.
  const fromLog = (table: typeof activities | typeof tasks) =>
    db
      .select({ id: table.id })
      .from(table)
      .where(and(live(table), inArray(table.rawLogId, ids)));
  const rows = await db
    .selectDistinct({ entityId: entityMentions.entityId })
    .from(entityMentions)
    .where(
      and(
        live(entityMentions),
        or(
          and(eq(entityMentions.targetType, 'raw_log'), inArray(entityMentions.targetId, ids)),
          and(
            eq(entityMentions.targetType, 'activity'),
            inArray(entityMentions.targetId, fromLog(activities)),
          ),
          and(
            eq(entityMentions.targetType, 'task'),
            inArray(entityMentions.targetId, fromLog(tasks)),
          ),
        ),
      ),
    );
  return rows.map((row) => row.entityId);
}
