import { aroundInstants } from '@avchetan/db/sqlite';
import { tool } from 'ai';
import { z } from 'zod';
import { aggregate, aggregationSchema, groupingSchema } from './compute';
import type { ToolContext } from './tool-context';
import {
  clip,
  cutNote,
  DEFAULT_LIST,
  date,
  filters,
  MAX_DATED_SEARCH,
  MAX_LIST,
  savedAt,
  savedOf,
  WRITTEN_LATER_DAYS,
} from './tool-helpers';

/** Ask tools over entries: categories, tags, search, activities, metrics, the entries themselves. */
export function entryTools(context: ToolContext) {
  const {
    scope,
    citations,
    searchHistory,
    db,
    queries,
    repos,
    cite,
    refOf,
    categoryName,
    dated,
    matchingActivities,
  } = context;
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
  };
}
