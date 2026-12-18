import { ENTITY_KINDS } from '@avchetan/db';
import {
  aroundInstants,
  type ClientStore,
  type DataScope,
  type RawLog,
  type Task,
  taskState,
} from '@avchetan/db/sqlite';
import { isValidLocalDate, type LocalDate, localDate, localTime } from '@avchetan/shared';
import { tool } from 'ai';
import { z } from 'zod';
import { screenToolOutput, screenTotals } from '../screen-time/facts';
import { aggregate, aggregationSchema, groupingSchema, streaks } from './compute';

const MAX_ROWS = 5000;
/** Entries read for a dated word search, before each one's own date is checked. */
const MAX_DATED_SEARCH = 500;
/** Search by meaning also looks this many days after the range: "last Tuesday I ran 5 km". */
const WRITTEN_LATER_DAYS = 7;

/** Added to a result counted from the newest MAX_ROWS rows only, so the answer says so. */
const cutNote = (cut: boolean) =>
  cut
    ? {
        onlyNewest: MAX_ROWS,
        note: `Only the newest ${MAX_ROWS} matching rows were read: say the real number may be higher.`,
      }
    : {};
const DEFAULT_LIST = 30;
const MAX_LIST = 100;
const MAX_TEXT = 500;

const date = z.string().describe('YYYY-MM-DD').optional();
const filters = {
  category: z.string().optional().describe('Category slug from list_categories'),
  tag: z.string().optional().describe('Tag path; nested tags are included'),
  from: date,
  to: date,
};

const clip = (text: string | null) => (text ? text.slice(0, MAX_TEXT) : null);

/**
 * When an entry was written, local to where it was written: `YYYY-MM-DD HH:MM`. Not when it
 * happened: the model decides that from the words ("now going to sleep", but not "ran this
 * morning"), as the prompt says. Stored times come with v0.5.0 (roadmap).
 */
export function savedAt(log: Pick<RawLog, 'capturedAt' | 'capturedTz'>): string {
  return `${localDate(log.capturedAt, log.capturedTz)} ${localTime(log.capturedAt, log.capturedTz)}`;
}

const savedOf = (log: RawLog | undefined) => (log ? { saved: savedAt(log) } : {});

/**
 * Answers are shown as plain text. Models also write 【3】 and [1, 2], which become [3] [1] [2],
 * and **bold**, which would show its asterisks.
 */
export function normalizeCitations(text: string): string {
  return text
    .replaceAll('**', '')
    .replace(/[[【]\s*(\d+(?:\s*[,，]\s*\d+)*)\s*[\]】]/g, (_match, numbers: string) =>
      numbers
        .split(/\s*[,，]\s*/)
        .map((number) => `[${number}]`)
        .join(' '),
    );
}

/** Gives each source entry a short number for the model to cite as [3]. */
export function createCitations() {
  const numbers = new Map<string, number>();
  return {
    numberOf(rawLogId: string): number {
      const known = numbers.get(rawLogId);
      if (known) return known;
      numbers.set(rawLogId, numbers.size + 1);
      return numbers.size;
    },
    /** Removes citations nothing was ever numbered with: a model sometimes cites a total. */
    withoutInvented(answer: string): string {
      const known = new Set(numbers.values());
      return answer.replace(/\s*\[(\d+)\]/g, (citation, number) =>
        known.has(Number(number)) ? citation : '',
      );
    },
    /** Log IDs for the numbers really found in `answer`. */
    citedIn(answer: string): { number: number; rawLogId: string }[] {
      const used = new Set(
        [...normalizeCitations(answer).matchAll(/\[(\d+)\]/g)].map((match) => Number(match[1])),
      );
      return [...numbers]
        .filter(([, number]) => used.has(number))
        .map(([rawLogId, number]) => ({ number, rawLogId }));
    },
  };
}
export type Citations = ReturnType<typeof createCitations>;

/**
 * Search by meaning on the hub (`POST /v2/search`): raw log IDs, closest first, or `null` when
 * the hub can't be reached or has search off. Apps pass it; without it the tool isn't offered.
 */
export type SearchHistory = (input: {
  query: string;
  /** Bounds on when entries were saved (instants), when the question names dates. */
  from?: string | undefined;
  to?: string | undefined;
}) => Promise<{ rawLogId: string }[] | null>;

/**
 * Read-only tools the model answers from. `scope` decides whether private entries are visible:
 * they never are when the model is a cloud one, whatever the question.
 */
export function createAnalysisTools(
  store: ClientStore,
  context: {
    scope: DataScope;
    today: LocalDate;
    citations: Citations;
    searchHistory?: SearchHistory | undefined;
  },
) {
  const { scope, today, citations, searchHistory } = context;
  const { db, queries, people, repos } = store;
  const cite = (rawLogId: string | null) => (rawLogId ? citations.numberOf(rawLogId) : null);
  /**
   * A row from no entry (a task added by hand) gets no ref at all: given `ref: null`, a model
   * cited another entry's number for it (v0.7.0 Day 4 live eval).
   */
  const refOf = (rawLogId: string | null) =>
    rawLogId ? { ref: citations.numberOf(rawLogId) } : {};
  /**
   * An open task past its due date says "overdue": asked for overdue tasks, a model read "open"
   * as "not overdue" and answered that there were none (v0.7.0 Day 4 live eval).
   */
  const stateOf = (task: Pick<Task, 'completedAt' | 'cancelledAt' | 'dueDate'>) => {
    const state = taskState(task);
    return state === 'open' && task.dueDate !== null && task.dueDate < today ? 'overdue' : state;
  };

  /** The category IDs behind a slug: several, when categories were merged. */
  async function categoryIds(slug: string): Promise<string[]> {
    const rows = await repos.categories.listResolved(db);
    return rows.filter(({ resolved }) => resolved.slug === slug).map(({ id }) => id);
  }

  async function categoryName(): Promise<(id: string) => string> {
    const rows = await repos.categories.listResolved(db);
    const slugs = new Map(rows.map(({ id, resolved }) => [id, resolved.slug]));
    return (id) => slugs.get(id) ?? 'other';
  }

  /** "Yesterday my knee hurt" belongs to the day it happened, not the day it was typed. */
  async function dated(logs: readonly RawLog[], from?: string, to?: string) {
    const { activities } = await queries.extractedFrom(
      db,
      logs.map((log) => log.id),
    );
    const happenedOn = new Map(activities.map((row) => [row.rawLogId, row.loggedDate]));
    return logs
      .map((log) => ({
        log,
        date: happenedOn.get(log.id) ?? localDate(log.capturedAt, log.capturedTz),
      }))
      .filter(({ date }) => (!from || date >= from) && (!to || date <= to))
      .map(({ log, date }) => ({
        ref: citations.numberOf(log.id),
        date,
        saved: savedAt(log),
        text: clip(log.content),
      }));
  }

  /**
   * Activities matching the filters, newest first, filtered in the query. `cut`: there were
   * more than MAX_ROWS, so totals count only the newest.
   */
  async function matchingActivities(input: {
    category?: string | undefined;
    tag?: string | undefined;
    from?: string | undefined;
    to?: string | undefined;
  }) {
    const ids = input.category ? await categoryIds(input.category) : undefined;
    if (ids?.length === 0) return { rows: [], cut: false };
    const rows = await queries.activitiesForAnalysis(db, {
      ...scope,
      from: input.from,
      to: input.to,
      categoryIds: ids,
      tagPath: input.tag,
      limit: MAX_ROWS,
    });
    return { rows, cut: rows.length === MAX_ROWS };
  }

  return {
    list_categories: tool({
      description: 'List the category slugs. Call this before filtering by category.',
      inputSchema: z.object({}),
      execute: async () => {
        const categories = await repos.categories.listActive(db, scope);
        return categories.map(({ slug, name }) => ({ slug, name }));
      },
    }),

    list_tags: tool({
      description: 'List known tags, optionally starting with a prefix.',
      inputSchema: z.object({ prefix: z.string().optional() }),
      execute: async ({ prefix }) => {
        const paths = await repos.tags.listRecentPaths(db, MAX_LIST, scope);
        return prefix ? paths.filter((path) => path.startsWith(prefix)) : paths;
      },
    }),

    search_entries: tool({
      description:
        'Search the original text of entries for a word, like knee or a person’s name. Use this ' +
        'for symptoms, people, places and anything else not in a metric. Newest first.',
      inputSchema: z.object({
        text: z.string().min(1).describe('One word or a short phrase'),
        from: date,
        to: date,
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
      }),
      execute: async ({ text, from, to, limit }) => {
        const datedSearch = Boolean(from || to);
        // With dates, the query keeps the entries that may belong to them, then each one's
        // own date decides: the limit applies to the answer, not to the newest entries.
        const logs = await queries.searchLogs(db, {
          ...scope,
          text,
          limit: datedSearch ? MAX_DATED_SEARCH : (limit ?? DEFAULT_LIST),
          ...(datedSearch ? { around: { from, to } } : {}),
        });
        return (await dated(logs, from, to)).slice(0, limit ?? DEFAULT_LIST);
      },
    }),

    ...(searchHistory
      ? {
          search_history: tool({
            description:
              'Find entries by meaning, when the words may differ: "knee pain" also finds "stiff ' +
              'leg". Closest first. Answers unavailable when the hub cannot be reached; then use ' +
              'search_entries.',
            inputSchema: z.object({
              query: z.string().min(1).describe('What to look for, in a few words'),
              from: date,
              to: date,
            }),
            execute: async ({ query, from, to }) => {
              // The hub bounds when entries were saved; dated() then checks each one's day.
              const saved = aroundInstants({ from, to }, WRITTEN_LATER_DAYS);
              const found = await searchHistory({
                query,
                ...(saved.start ? { from: saved.start } : {}),
                ...(saved.end ? { to: saved.end } : {}),
              });
              if (found === null) return { unavailable: true };
              // Read here, so the privacy scope applies whatever the hub returned.
              const order = new Map(found.map(({ rawLogId }, index) => [rawLogId, index]));
              const logs = await queries.logsById(db, [...order.keys()], scope);
              logs.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
              return dated(logs, from, to);
            },
          }),
        }
      : {}),

    query_activities: tool({
      description:
        'Find activities that happened, newest first, with their metrics. Each has a ref to cite.',
      inputSchema: z.object({
        ...filters,
        text: z.string().optional().describe('Words in the title or notes'),
        limit: z.number().int().min(1).max(MAX_LIST).optional(),
      }),
      execute: async ({ text, limit, ...input }) => {
        const slugOf = await categoryName();
        const needle = text?.toLowerCase();
        const matching = await matchingActivities(input);
        const rows = matching.rows.filter(
          (row) =>
            !needle ||
            row.title.toLowerCase().includes(needle) ||
            row.notes?.toLowerCase().includes(needle),
        );
        const shown = rows.slice(0, limit ?? DEFAULT_LIST);
        const logs = await queries.logsById(
          db,
          shown.flatMap((row) => (row.rawLogId ? [row.rawLogId] : [])),
          scope,
        );
        const logOf = new Map(logs.map((log) => [log.id, log]));
        return {
          totalFound: rows.length,
          ...cutNote(matching.cut),
          activities: shown.map((row) => ({
            ...refOf(row.rawLogId),
            date: row.loggedDate,
            ...savedOf(row.rawLogId ? logOf.get(row.rawLogId) : undefined),
            category: slugOf(row.categoryId),
            title: row.title,
            notes: clip(row.notes),
            metrics: row.metrics,
          })),
        };
      },
    }),

    aggregate_metrics: tool({
      description:
        'Count activities, or total, average, min or max a metric such as duration_min or ' +
        'distance_km. Use this for every number. Omit metric to count activities.',
      inputSchema: z.object({
        ...filters,
        metric: z.string().optional(),
        agg: aggregationSchema,
        groupBy: groupingSchema.optional(),
      }),
      execute: async ({ metric, agg, groupBy, ...input }) => {
        const { rows, cut } = await matchingActivities(input);
        const used = metric ? rows.filter((row) => typeof row.metrics[metric] === 'number') : rows;
        const measured = used.map((row) => ({
          date: row.loggedDate,
          value: metric ? (row.metrics[metric] as number) : 1,
        }));
        return {
          ...aggregate(measured, metric ? agg : 'count', groupBy ?? 'none'),
          ...cutNote(cut),
          sourceRefs: used.slice(0, 10).map((row) => cite(row.rawLogId)),
        };
      },
    }),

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

    get_logs: tool({
      description: 'Read the full text of entries by their ref.',
      inputSchema: z.object({ refs: z.array(z.number().int()).max(10) }),
      execute: async ({ refs }) => {
        const known = citations.citedIn(refs.map((ref) => `[${ref}]`).join(' '));
        const logs = await queries.logsById(
          db,
          known.map((item) => item.rawLogId),
          scope,
        );
        return logs.map((log) => ({
          ref: citations.numberOf(log.id),
          saved: savedAt(log),
          text: clip(log.content),
        }));
      },
    }),

    // Screen time (docs/product/screen-time.md#6): app names only to a model on this PC, the
    // same line as private entries.
    screen_time: tool({
      description:
        'Screen time on the PC for a period: minutes on screen, by project, focus blocks and ' +
        'minutes after 23:00 each night. Counted by the app, not written by the person.',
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
