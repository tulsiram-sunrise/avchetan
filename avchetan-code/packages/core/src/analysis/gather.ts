import { aroundInstants, type ClientStore, type DataScope, type RawLog } from '@avchetan/db/sqlite';
import { addDays, daysBetween, type LocalDate, type TimeZone } from '@avchetan/shared';
import { PERIOD_WORDS, type QuestionPeriod } from './question-facts';
import { type Citations, type createAnalysisTools, type SearchHistory, savedAt } from './tools';

/**
 * Before the model answers, code gathers the entries a question most likely needs, so the model
 * answers in its first pass instead of looking things up pass after pass (v0.7.0 Day 3,
 * docs/product/answers-v0.7.0.md#2-faster-ask). Day 1 measured about 2,200 tokens of rules and
 * tool descriptions in every pass on the hub, and an answering pass slowest at 4,087 tokens: the
 * budget below keeps the gathered entries to about 1,000 tokens more (20 entries and 5,000
 * characters in the first run added about 870 tokens to every first pass; trimmed after it).
 */

/** At most this many entries… */
export const MAX_GATHERED = 15;
/** …and this many characters of their text in all. */
export const MAX_GATHERED_CHARS = 4_000;
/** Each entry's text is cut to this. */
const MAX_ENTRY_CHARS = 400;
/** A period this long or shorter has its own days' entries gathered; a longer one is left to search and the totals. */
const MAX_PERIOD_DAYS = 7;
/** Found by meaning, and by each word of the question. */
const MEANING_HITS = 8;
const WORD_HITS = 6;
const MAX_WORDS = 4;
/** Search by meaning also looks this many days after the period, as the tool does. */
const WRITTEN_LATER_DAYS = 7;

/** Words that say nothing about what to look for. */
const COMMON_WORDS = new Set(
  (
    'a an and any are as at be been being but by can could did do does doing done for from get got had has have how ' +
    'i if im in into is it its ive just last me more most much my mine no not now of on or our over same so than ' +
    'that the their them then there these they this those to too up us usually was we were what whats when where ' +
    'which while who whom why will with would you your ever still yet very many total compared compare tell show ' +
    'all some much again since about week weeks month months year years day days time times better worse less ' +
    'kitna kitni kitne maine mai mera meri kya kab'
  ).split(' '),
);

/** The words of a question worth searching for: "When did my knee hurt?" → knee, hurt. */
export function searchWordsOf(question: string): string[] {
  const words = question
    .toLowerCase()
    .replace(PERIOD_WORDS, ' ')
    .replace(/['’]s\b/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length >= 3 && !COMMON_WORDS.has(word) && !/^\d+$/.test(word))
    // Searches match the start of words: "workouts" finds "workout" only without its s.
    .map((word) =>
      word.length > 4 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : word,
    );
  return [...new Set(words)].slice(0, MAX_WORDS);
}

/** A result code looked up before the model starts, given as a tool call the model already made. */
export type Lookup = { toolName: string; input: unknown; output: unknown };

type AnalysisTools = ReturnType<typeof createAnalysisTools>;

/** Questions about tasks, and about overdue ones. */
const TASK_WORDS =
  /\b(?:tasks?|to-?dos?|chores?|overdue|pending|due|reminders?|need to do|have to do|still open)\b/;
const OVERDUE_WORDS = /\b(?:overdue|late|missed)\b/;
/** Questions about promises: what the person owes someone, or is owed. */
const PROMISE_WORDS = /\b(?:promis\w*|owes?|owed|supposed to|commit\w*)\b/;
/** Kept short: the 138 s pass in the first Day 3 run read a long task list. */
const LOOKUP_LIMIT = 12;

/** Runs a tool as code, not the model: no call ID or messages of its own. */
async function run<Input>(
  tools: AnalysisTools,
  toolName: keyof AnalysisTools,
  input: Input,
): Promise<Lookup | null> {
  const execute = (tools[toolName] as { execute?: (input: Input, options: never) => unknown })
    .execute;
  if (!execute) return null;
  const output = await execute(input, {
    toolCallId: `prepared-${toolName}`,
    messages: [],
    context: {},
  } as never);
  return { toolName, input, output };
}

/**
 * The tool results a question most likely needs besides entries, looked up by code (v0.7.0
 * Day 3: in the first measured run the model still looked up tasks, promises or a person in its
 * first pass, costing a pass each): open or overdue tasks when it asks about tasks; the person it
 * names, when one is known; that person's promises (or everyone's) when it asks about promises.
 */
export async function gatherLookups(
  store: ClientStore,
  context: { question: string; today: LocalDate; scope: DataScope; tools: AnalysisTools },
): Promise<Lookup[]> {
  const { question, today, scope, tools } = context;
  const text = question.toLowerCase();
  const lookups: (Lookup | null)[] = [];

  if (TASK_WORDS.test(text)) {
    lookups.push(
      await run(tools, 'query_tasks', {
        status: OVERDUE_WORDS.test(text) ? 'overdue' : 'open',
        limit: LOOKUP_LIMIT,
      }),
    );
  }

  let person: string | undefined;
  for (const word of searchWordsOf(question.replace(PROMISE_WORDS, ' '))) {
    const found = await store.people.findEntities(store.db, {
      ...scope,
      today,
      name: word,
      kind: 'person',
      limit: 3,
    });
    // "read" must not find Reading Club: a name, or one of its words, starts with it.
    const named = found.some(({ entity }) =>
      entity.name
        .toLowerCase()
        .split(/\s+/)
        .some((part) => part.startsWith(word)),
    );
    if (named) {
      person = word;
      break;
    }
  }
  if (person) {
    lookups.push(await run(tools, 'query_entities', { name: person, kind: 'person', limit: 3 }));
  }
  if (PROMISE_WORDS.test(text)) {
    lookups.push(
      await run(tools, 'query_commitments', {
        ...(person ? { person } : {}),
        limit: LOOKUP_LIMIT,
      }),
    );
  }
  return lookups.filter((lookup) => lookup !== null);
}

export type GatheredEntry = { ref: number; saved: string; text: string };
export type Gathered = { entries: GatheredEntry[]; searchedFor: string[] };

/**
 * The entries code gathers for a question, most likely first: found by meaning (on the hub),
 * found by its words, the period's days when it names a short one, then today and yesterday.
 * Each is numbered with the same citations the tools use. Private entries only within `scope`.
 */
export async function gatherEntries(
  store: ClientStore,
  context: {
    question: string;
    period: QuestionPeriod | null;
    today: LocalDate;
    timeZone: TimeZone;
    scope: DataScope;
    citations: Citations;
    searchHistory?: SearchHistory | undefined;
  },
): Promise<Gathered> {
  const { question, period, today, timeZone, scope, citations, searchHistory } = context;
  const { db, queries } = store;
  const inScope = (log: RawLog) => scope.includePrivate || log.privacy === 'normal';
  const newestFirst = (logs: RawLog[]) =>
    [...logs].sort((a, b) => b.capturedAt.localeCompare(a.capturedAt) || b.id.localeCompare(a.id));

  const groups: RawLog[][] = [];

  if (searchHistory) {
    const saved = aroundInstants(period ?? {}, WRITTEN_LATER_DAYS);
    const found = await searchHistory({
      query: question,
      ...(saved.start ? { from: saved.start } : {}),
      ...(saved.end ? { to: saved.end } : {}),
    });
    if (found) {
      const ids = found.slice(0, MEANING_HITS).map(({ rawLogId }) => rawLogId);
      const order = new Map(ids.map((id, index) => [id, index]));
      // Read here, so the privacy scope applies whatever the hub returned.
      const logs = await queries.logsById(db, ids, scope);
      groups.push(logs.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0)));
    }
  }

  const words = searchWordsOf(question);
  for (const text of words) {
    groups.push(
      await queries.searchLogs(db, {
        ...scope,
        text,
        limit: WORD_HITS,
        ...(period ? { around: { from: period.from, to: period.to } } : {}),
      }),
    );
  }

  if (period && daysBetween(period.from, period.to) < MAX_PERIOD_DAYS) {
    const logs = await queries.entriesBetween(db, {
      first: period.from,
      last: period.to,
      timeZone,
    });
    groups.push(newestFirst(logs.filter(inScope)));
  }

  const recent = await queries.entriesBetween(db, {
    first: addDays(today, -1),
    last: today,
    timeZone,
  });
  groups.push(newestFirst(recent.filter(inScope)));

  const seen = new Set<string>();
  const entries: GatheredEntry[] = [];
  let chars = 0;
  for (const log of groups.flat()) {
    if (entries.length >= MAX_GATHERED) break;
    if (seen.has(log.id)) continue;
    seen.add(log.id);
    const text = log.content.slice(0, MAX_ENTRY_CHARS);
    if (chars + text.length > MAX_GATHERED_CHARS) continue;
    chars += text.length;
    entries.push({ ref: citations.numberOf(log.id), saved: savedAt(log), text });
  }
  return { entries, searchedFor: words };
}
