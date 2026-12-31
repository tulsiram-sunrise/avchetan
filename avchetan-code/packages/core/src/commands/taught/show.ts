import { type ClientStore, filterLogs } from '@avchetan/db/sqlite';
import { dayRange, type LocalDate, type RecipeStep, type TimeZone } from '@avchetan/shared';
import { dayWords, showRange } from './days';

/** What a `show` step lists, under the capture box (docs/product/teach-avchetan.md §1). */
export type ShownList = {
  title: string;
  /** At most `MAX_SHOWN`; `more` is how many were left out. */
  lines: { id: string; text: string }[];
  more: number;
};

export type ShowStep = Extract<RecipeStep, { do: 'show' }>;
export type ShowDeps = { store: ClientStore; today: LocalDate; timeZone: TimeZone };

export const MAX_SHOWN = 10;
/** Entries read for one list; more than this says so only as "and N more" of these. */
const MAX_READ = 500;

export function showTitle(step: ShowStep): string {
  switch (step.what) {
    case 'tasks_done':
      return `Tasks done ${dayWords(step.when)}`;
    case 'tasks_due':
      return `Tasks due ${dayWords(step.when)}`;
    case 'tasks_overdue':
      return 'Overdue tasks';
    case 'waiting_on':
      return 'Waiting on';
    case 'entries': {
      const about = [step.words ? `“${step.words}”` : null, step.tag ? `#${step.tag}` : null];
      const words = about.filter((part) => part !== null).join(' and ');
      return `Entries ${words ? `with ${words} ` : ''}${dayWords(step.when)}`;
    }
  }
}

/** One line of an entry: its first words, however long it is. */
function firstLine(content: string): string {
  const line = content.replace(/\s+/g, ' ').trim();
  return line.length > 120 ? `${line.slice(0, 120)}…` : line;
}

const asLine = (task: { id: string; title: string }) => ({ id: task.id, text: task.title });

// Private entries show too: this is the person's own device, and a locked app asks to unlock first.
const scope = { includePrivate: true };

async function readLines(step: ShowStep, deps: ShowDeps): Promise<ShownList['lines']> {
  const { store, today, timeZone } = deps;
  const { db, queries, people } = store;
  switch (step.what) {
    case 'tasks_done': {
      const { from, to } = showRange(step.when, today);
      const range = { from: dayRange(from, timeZone).from, to: dayRange(to, timeZone).to };
      return (await queries.tasksCompletedBetween(db, { ...scope, ...range })).map(asLine);
    }
    case 'tasks_due': {
      const { from, to } = showRange(step.when, today);
      const open = await queries.openTasks(db);
      return open
        .filter(({ dueDate }) => dueDate !== null && dueDate >= from && dueDate <= to)
        .map(asLine);
    }
    case 'tasks_overdue': {
      const open = await queries.openTasks(db);
      return open.filter(({ dueDate }) => dueDate !== null && dueDate < today).map(asLine);
    }
    case 'waiting_on': {
      const waiting = await people.promises(db, {
        ...scope,
        today,
        direction: 'owed_to_me',
        status: 'open',
      });
      return waiting.map(({ task, entity }) => ({
        id: `${task.id} ${entity.id}`,
        text: `${entity.name}: ${task.title}`,
      }));
    }
    case 'entries': {
      const { from, to } = showRange(step.when, today);
      const tag = step.tag ? { tagPath: step.tag } : {};
      const logs = step.words
        ? await queries.searchLogs(db, {
            ...scope,
            text: step.words,
            limit: MAX_READ,
            filters: { ...tag, from, to, timeZone },
          })
        : await taggedOn({ from, to }, step.tag, deps);
      return logs.map((log) => ({ id: log.id, text: firstLine(log.content) }));
    }
  }
}

async function taggedOn(
  { from, to }: { from: LocalDate; to: LocalDate },
  tag: string | null,
  { store, timeZone }: ShowDeps,
) {
  const logs = await store.queries.entriesBetween(store.db, { first: from, last: to, timeZone });
  // Newest first, as Search lists them, so the ones left out are the oldest.
  logs.reverse();
  if (!tag) return logs;
  const ids = logs.map((log) => log.id);
  return filterLogs(store.db, ids, { ...scope, filters: { tagPath: tag } });
}

export async function showList(step: ShowStep, deps: ShowDeps): Promise<ShownList> {
  const lines = await readLines(step, deps);
  return {
    title: showTitle(step),
    lines: lines.slice(0, MAX_SHOWN),
    more: Math.max(0, lines.length - MAX_SHOWN),
  };
}
