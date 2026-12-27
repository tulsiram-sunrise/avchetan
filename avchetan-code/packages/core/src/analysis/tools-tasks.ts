import { ENTITY_KINDS } from '@avchetan/db';
import { taskState } from '@avchetan/db/sqlite';
import { isValidLocalDate } from '@avchetan/shared';
import { tool } from 'ai';
import { z } from 'zod';
import { screenToolOutput, screenTotals } from '../screen-time/facts';
import { streaks } from './compute';
import type { ToolContext } from './tool-context';
import { clip, cutNote, DEFAULT_LIST, date, filters, MAX_LIST, MAX_ROWS } from './tool-helpers';

/** Ask tools over tasks, people, promises, streaks and screen time. */
export function taskTools(context: ToolContext) {
  const { store, scope, today, db, queries, people, cite, refOf, stateOf, matchingActivities } =
    context;
  return {
    query_tasks: tool({
      description:
        'Find tasks by status: open, done, cancelled or overdue. Each has a ref to cite.',
      inputSchema: z.object({
        status: z.enum(['open', 'done', 'cancelled', 'overdue']),
        from: date,
        to: date,
        tag: filters.tag,
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
      }),
      execute: async ({ status, from, to, tag, limit }) => {
        const matches = await queries.tasksForAnalysis(db, {
          ...scope,
          status,
          today,
          from,
          to,
          tagPath: tag,
          limit: MAX_ROWS,
        });
        return {
          totalFound: matches.length,
          ...cutNote(matches.length === MAX_ROWS),
          tasks: matches.slice(0, limit ?? DEFAULT_LIST).map((row) => ({
            ...refOf(row.rawLogId),
            title: row.title,
            notes: clip(row.notes),
            dueDate: row.dueDate,
            status: stateOf(row),
            ...(row.completionNote ? { doneNote: clip(row.completionNote) } : {}),
            ...(row.progressPct !== null && taskState(row) === 'open'
              ? { partlyDonePct: row.progressPct }
              : {}),
          })),
        };
      },
    }),
    query_entities: tool({
      description:
        'Find people (or places, organizations, …) by name or by a topic they came up with. Gives ' +
        'each one the last day you were together (lastSeen), the last day they were mentioned, ' +
        'open promises, and recent entry refs. Use for "when did I last see X" and "who did I ' +
        'talk to about Y".',
      inputSchema: z.object({
        name: z.string().min(1).optional().describe('A name or part of one'),
        kind: z.enum(ENTITY_KINDS).optional().describe('Default: any kind'),
        topic: z
          .string()
          .min(1)
          .optional()
          .describe('A word from the entries, like migration: finds who those entries mention'),
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
      }),
      execute: async ({ name, kind, topic, limit }) => {
        let ids: string[] | undefined;
        if (topic) {
          const logs = await queries.searchLogs(db, { ...scope, text: topic, limit: MAX_LIST });
          ids = await people.entitiesInLogs(
            db,
            logs.map((log) => log.id),
          );
        }
        const found = await people.findEntities(db, {
          ...scope,
          today,
          name,
          kind,
          ids,
          limit: limit ?? DEFAULT_LIST,
        });
        return found.map((row) => ({
          name: row.entity.name,
          kind: row.entity.kind,
          otherNames: row.entity.aliases,
          lastSeen: row.lastSeen,
          lastMentioned: row.lastMentioned,
          entries: row.rawLogIds.length,
          openPromisesYouOwe: row.youOwe,
          openPromisesOwedToYou: row.waitingOn,
          recentRefs: row.rawLogIds.slice(0, 10).map((id) => cite(id)),
        }));
      },
    }),
    query_commitments: tool({
      description:
        'Promises: tasks you owe someone (i_owe) or that someone owes you (owed_to_me). Use for ' +
        '"what do I owe X" and "what is X supposed to send me". Each has a ref to cite.',
      inputSchema: z.object({
        person: z.string().min(1).optional().describe('A name or part of one; default: everyone'),
        direction: z.enum(['i_owe', 'owed_to_me', 'both']).optional().describe('Default: both'),
        status: z.enum(['open', 'done', 'overdue']).optional().describe('Default: open'),
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
      }),
      execute: async ({ person, direction, status, limit }) => {
        let entityIds: string[] | undefined;
        if (person) {
          const found = await people.findEntities(db, {
            ...scope,
            today,
            name: person,
            limit: MAX_LIST,
          });
          entityIds = found.map((row) => row.entity.id);
          if (entityIds.length === 0) return { totalFound: 0, promises: [], unknownPerson: person };
        }
        const items = await people.promises(db, {
          ...scope,
          today,
          entityIds,
          direction: direction ?? 'both',
          status: status ?? 'open',
        });
        return {
          totalFound: items.length,
          promises: items.slice(0, limit ?? DEFAULT_LIST).map((item) => ({
            ...refOf(item.task.rawLogId),
            title: item.task.title,
            person: item.entity.name,
            direction: item.role === 'owed_to' ? 'i_owe' : 'owed_to_me',
            dueDate: item.task.dueDate,
            status: stateOf(item.task),
          })),
        };
      },
    }),
    streaks: tool({
      description: 'Consecutive days with an activity in a category or tag.',
      inputSchema: z.object({ category: filters.category, tag: filters.tag }),
      execute: async (input) => {
        const { rows } = await matchingActivities(input);
        return streaks(
          rows.map((row) => row.loggedDate),
          today,
        );
      },
    }),
    screen_time: tool({
      description:
        'Screen time on the PC and the phone for a period: minutes on screen, by project, ' +
        'focus blocks and minutes after 23:00 each night. Counted by the app, not written by the person.',
      inputSchema: z.object({
        from: z.string().describe('YYYY-MM-DD'),
        to: z.string().describe('YYYY-MM-DD'),
      }),
      execute: async ({ from, to }) => {
        if (!isValidLocalDate(from) || !isValidLocalDate(to) || from > to) {
          return { error: 'Give from and to as YYYY-MM-DD, from on or before to.' };
        }
        const totals = await screenTotals(store, from, to);
        return screenToolOutput(totals, { apps: scope.includePrivate });
      },
    }),
  };
}
