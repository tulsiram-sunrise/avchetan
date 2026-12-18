import {
  type Activity,
  type ClientStore,
  type RawLog,
  seedCategoryId,
  type Task,
} from '@avchetan/db/sqlite';
import {
  addDays,
  createLogger,
  derivedId,
  type LocalDate,
  localDate,
  localTime,
  type TimeZone,
  toAppError,
  weekdayOf,
} from '@avchetan/shared';
import { z } from 'zod';
import { generateStructured, type LlmDeps } from '../llm/generate-structured';
import { dayCategories } from '../normalize/day-summary';
import { type BriefFacts, buildPrompt, SYSTEM } from '../prompts/daily-brief.v5';
import type { ModelConfig } from '../providers/config';
import { screenFactsText, screenTotals } from '../screen-time/facts';
import { NOTES_LOOKS_LIKE, saysNothing } from './answer-parts';
import { isFrictionTag, mayReadPrivate } from './review-rules';
import { isSunday, makeWeeklyReview } from './weekly-review';

const log = createLogger('daily-brief');

/** `metrics.kind` of the brief's activity row (docs/product/daily-brief.md). */
export const DAILY_BRIEF_KIND = 'daily_brief';
export const DAILY_BRIEF_TITLE = 'Daily brief';

/** Every device and the server derive the same ID, so two briefs for a day converge on one row. */
export const dailyBriefId = (day: LocalDate): string => derivedId('daily-brief', day);

/** Long days stay within a small model's context. */
const MAX_ENTRIES = 60;
const MAX_ENTRY_CHARS = 400;
const MAX_TITLES_PER_CATEGORY = 6;
const MAX_TAGS = 20;

export const briefTextSchema = z.object({
  wentWell: z.string().min(1).max(400),
  needsAttention: z.string().min(1).max(400).nullable(),
  /** The model's own reading, shown under "It looks like"; null when it has none (prompt v4). */
  observation: z.string().min(1).max(400).nullable(),
});
export type BriefText = z.infer<typeof briefTextSchema>;

/**
 * The labels each line of a brief's `notes` starts with since v0.7.0, so a brief without an
 * observation can't be read as one with it. They stay in English, like the app.
 */
const BRIEF_LABELS = {
  wentWell: 'Went well:',
  needsAttention: 'Needs attention:',
  observation: NOTES_LOOKS_LIKE,
} as const satisfies Record<keyof BriefText, string>;
type BriefPart = keyof typeof BRIEF_LABELS;

/**
 * The day's screen time line, written by the app (never the model) and shown under its own
 * heading (v0.8.0 Day 8). It syncs with the brief, so it never names an app.
 */
export const ON_SCREEN_LABEL = 'On screen:';
export const ON_SCREEN_HEADING = 'On screen';

/** A brief as read back: the model's parts, and the app's own screen-time line. */
export type ParsedBrief = BriefText & { onScreen: string | null };

/**
 * The brief's `notes`: one labelled line per part, parts with nothing to say left out, then
 * the app's screen-time line when the day has one.
 */
export function briefNotes(text: BriefText, onScreen: string | null = null): string {
  const lines = (Object.keys(BRIEF_LABELS) as BriefPart[]).flatMap((part) => {
    const line = text[part];
    // A model sometimes writes "null" or "None." for a part it has nothing for.
    if (line === null || (part !== 'wentWell' && saysNothing(line))) return [];
    return [`${BRIEF_LABELS[part]} ${line.replace(/\s+/g, ' ').trim()}`];
  });
  if (onScreen) lines.push(`${ON_SCREEN_LABEL} ${onScreen}`);
  return lines.join('\n');
}

/** A labelled brief (v0.7.0 on), or null when a line has no label (an older or edited one). */
function labelledBrief(lines: readonly string[]): ParsedBrief | null {
  const found: Partial<Record<BriefPart, string>> = {};
  let onScreen: string | null = null;
  for (const line of lines) {
    if (line.startsWith(ON_SCREEN_LABEL) && onScreen === null) {
      onScreen = line.slice(ON_SCREEN_LABEL.length).trim() || null;
      continue;
    }
    const part = (Object.keys(BRIEF_LABELS) as BriefPart[]).find((key) =>
      line.startsWith(BRIEF_LABELS[key]),
    );
    if (!part || found[part] !== undefined) return null;
    found[part] = line.slice(BRIEF_LABELS[part].length).trim();
  }
  if (!found.wentWell) return null;
  return {
    wentWell: found.wentWell,
    needsAttention: found.needsAttention || null,
    observation: found.observation || null,
    onScreen,
  };
}

/**
 * Reads `notes` back. Briefs made before v0.7.0 have no labels: two lines are Went well and the
 * observation, three have Needs attention in the middle (before prompt v3 they were Moved
 * forward and Friction, read under the new names). Anything else (an edited brief) shows as
 * plain lines.
 */
export function parseBriefNotes(notes: string | null): ParsedBrief | { lines: string[] } {
  const lines = (notes ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const labelled = labelledBrief(lines);
  if (labelled) return labelled;
  const [first, second, third] = lines;
  if (lines.length === 2 && first && second) {
    return { wentWell: first, needsAttention: null, observation: second, onScreen: null };
  }
  if (lines.length === 3 && first && second && third) {
    return { wentWell: first, needsAttention: second, observation: third, onScreen: null };
  }
  return { lines };
}

export function isDailyBrief(activity: Pick<Activity, 'origin' | 'metrics'>): boolean {
  return activity.origin === 'system' && activity.metrics.kind === DAILY_BRIEF_KIND;
}

/** The brief's row, deleted or not, or undefined if the day never had one. */
/**
 * Entries of the brief's day written or organized after it was made, for Days to offer Make it
 * again (audit bug 2). The brief is not remade by itself.
 */
export function entriesSinceBrief(
  entries: readonly Pick<RawLog, 'capturedAt' | 'processedAt'>[],
  brief: Pick<Activity, 'updatedAt'>,
): number {
  return entries.filter(
    (entry) =>
      entry.capturedAt > brief.updatedAt ||
      (entry.processedAt !== null && entry.processedAt > brief.updatedAt),
  ).length;
}

export function findDailyBrief(store: ClientStore, day: LocalDate): Promise<Activity | undefined> {
  return store.queries.activityById(store.db, dailyBriefId(day));
}

/** Everything the model is told about a day, counted here; null when the day has no entries. */
export async function collectBriefFacts(
  store: ClientStore,
  options: { day: LocalDate; timeZone: TimeZone; includePrivate: boolean },
): Promise<BriefFacts | null> {
  const { day, timeZone, includePrivate } = options;
  const { db, queries } = store;
  const allEntries = await queries.dayEntries(db, { day, timeZone });
  const entries = includePrivate
    ? allEntries
    : allEntries.filter((entry) => entry.privacy === 'normal');
  if (entries.length === 0) return null;

  const scope = { includePrivate };
  const [activities, tasks, rolledOver, resolved, routineDays] = await Promise.all([
    queries.activitiesForAnalysis(db, { ...scope, from: day, to: day, limit: 500 }),
    // "Today" is the day after, so no overdue list: only due and done that day.
    queries.dayTasks(db, { day, today: addDays(day, 1), timeZone }),
    queries.rolledOverTasks(db, { ...scope, day }),
    store.repos.categories.listResolved(db),
    store.repos.routines.daysOn(db, day),
  ]);
  const screen = await screenTotals(store, day, day);
  const categoryOf = new Map(resolved.map(({ id, resolved }) => [id, resolved]));
  const tags = await queries.tagCounts(db, {
    rawLogIds: entries.map((entry) => entry.id),
    activityIds: activities.map((activity) => activity.id),
  });

  // A task from a private entry stays out like its entry.
  const fromLogs = [...tasks.due, ...tasks.done].flatMap((task) =>
    task.rawLogId ? [task.rawLogId] : [],
  );
  const visible = includePrivate
    ? null
    : new Set((await queries.logsById(db, fromLogs, scope)).map((entry) => entry.id));
  const shareable = (task: Task) =>
    visible === null || task.rawLogId === null || visible.has(task.rawLogId);

  const doneThatDay = [...tasks.due, ...tasks.done].filter(
    (task) =>
      shareable(task) && task.completedAt !== null && localDate(task.completedAt, timeZone) === day,
  );
  // Due that day and still open; a cancelled task is not missed (§10).
  const openDue = tasks.due.filter(
    (task) => shareable(task) && task.completedAt === null && task.cancelledAt === null,
  );
  const routineTitles = (kind: 'confirm' | 'assumed', status: 'open' | 'done' | 'skipped') =>
    routineDays
      .filter(
        ({ routine, day: routineDay }) => routine.kind === kind && routineDay.status === status,
      )
      .map(({ routine }) => routine.title);

  const byCategory = dayCategories(activities, (id) => categoryOf.get(id)?.id ?? id);
  const minutes = byCategory.flatMap((category) =>
    category.durationMin !== null ? [category.durationMin] : [],
  );
  return {
    day,
    weekday: weekdayOf(day),
    entries: entries.slice(-MAX_ENTRIES).map((entry) => ({
      time: localTime(entry.capturedAt, timeZone),
      writtenOn:
        localDate(entry.capturedAt, timeZone) === day
          ? null
          : localDate(entry.capturedAt, timeZone),
      text: entry.content.replace(/\s+/g, ' ').trim().slice(0, MAX_ENTRY_CHARS),
    })),
    categories: byCategory.map((category) => ({
      name: categoryOf.get(category.categoryId)?.name ?? 'Other',
      activities: category.activities,
      minutes: category.durationMin,
      titles: activities
        .filter(
          (activity) =>
            (categoryOf.get(activity.categoryId)?.id ?? activity.categoryId) ===
            category.categoryId,
        )
        .slice(0, MAX_TITLES_PER_CATEGORY)
        .map((activity) => activity.title),
    })),
    totalMinutes: minutes.length > 0 ? minutes.reduce((sum, value) => sum + value, 0) : null,
    tasksDone: doneThatDay.map((task) => task.title),
    choresDone: routineTitles('confirm', 'done'),
    missed: {
      notDone: openDue.filter((task) => task.progressPct === null).map((task) => task.title),
      partlyDone: openDue.flatMap((task) =>
        task.progressPct !== null ? [{ title: task.title, progressPct: task.progressPct }] : [],
      ),
      choresNotTicked: routineTitles('confirm', 'open'),
      routinesNotKept: routineTitles('assumed', 'skipped'),
    },
    rolledOver: rolledOver.length,
    tags: tags.slice(0, MAX_TAGS),
    frictionTags: tags.filter((tag) => isFrictionTag(tag.path)).map((tag) => tag.path),
    // App names only to a model on this PC, like private entries.
    screen: screenFactsText(screen, { apps: includePrivate }),
  };
}

export type MakeBriefRequest = {
  day: LocalDate;
  timeZone: TimeZone;
  /** The analysis model first, then its fallbacks. */
  models: readonly ModelConfig[];
};

export type MakeBriefResult = { status: 'made'; brief: Activity } | { status: 'empty' };

/**
 * Makes (or makes again) a day's brief and saves it as a system activity. A day without
 * entries gets none and costs no model call. Throws the usual LLM errors.
 */
export async function makeDailyBrief(
  store: ClientStore,
  request: MakeBriefRequest,
  llm: LlmDeps,
): Promise<MakeBriefResult> {
  const facts = await collectBriefFacts(store, {
    day: request.day,
    timeZone: request.timeZone,
    includePrivate: mayReadPrivate(request.models),
  });
  if (!facts) return { status: 'empty' };
  // Shown with the brief and synced with it: never an app name.
  const onScreen = screenFactsText(await screenTotals(store, request.day, request.day), {
    apps: false,
  });

  const { output } = await generateStructured(
    {
      purpose: 'analysis',
      models: request.models,
      schema: briefTextSchema,
      system: SYSTEM,
      prompt: buildPrompt(facts),
    },
    llm,
  );
  const brief = await store.write((tx) =>
    store.repos.activities.saveSystem(tx, {
      id: dailyBriefId(request.day),
      categoryId: seedCategoryId('reflection'),
      title: DAILY_BRIEF_TITLE,
      loggedDate: request.day,
      notes: briefNotes(output, onScreen),
      metrics: { kind: DAILY_BRIEF_KIND },
    }),
  );
  // Sunday's brief also reviews the week (docs/product/weekly-review.md). Its wording falls back
  // to plain sentences on a model error, so only something unexpected lands here.
  if (isSunday(request.day)) {
    await makeWeeklyReview(
      store,
      { sunday: request.day, timeZone: request.timeZone, models: request.models },
      llm,
    ).catch((error: unknown) => {
      log.warn('weekly review failed', { code: toAppError(error).code });
    });
  }
  return { status: 'made', brief };
}
