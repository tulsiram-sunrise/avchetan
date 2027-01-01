import { dayCategories, dayCategoryText, isSunday, notInPlan } from '@avchetan/core';
import type { Activity, Category, RawLog, Task } from '@avchetan/db/sqlite';
import { formatLocalDate, localDate, monthOf } from '@avchetan/shared';
import { useMemo } from 'react';
import { useEntryTags } from '../queries/collections';
import { useDayPlan } from '../queries/day-plan';
import {
  useDayActivities,
  useDayEntries,
  useDayTasks,
  useOverdueOpen,
  useResolvedCategories,
  useSetOverdueOpen,
} from '../queries/days';
import { useExtracted } from '../queries/organize';
import { useServices } from '../services-context';
import { ChoreCard } from './chore-card';
import { DailyBrief } from './daily-brief';
import { DayCoverageCard } from './day-coverage-card';
import { DayEntries, useEntryLook } from './day-entries';
import { PlanCard, PlanMyDayButton } from './plan-card';
import { ScreenTimeCard } from './screen-time-card';
import { SummaryRow } from './summary-row';
import { TimelineEntry } from './timeline';
import { TaskRow } from './timeline-items';
import { panelClass, QuietButton } from './ui';
import { WeekCard } from './week-card';

/** One day on the Days page: its brief, cards, entries and tasks. */

export function DayPanel(props: {
  day: string;
  today: string;
  onToday: () => void;
  entryInView: string | null;
  onOpenTag?: ((path: string) => void) | undefined;
  onPlan: (replan?: boolean) => void;
}) {
  const { day, today } = props;
  const entries = useDayEntries(day);
  const dayActivities = useDayActivities(day);
  const tasks = useDayTasks(day, today);
  const plan = useDayPlan(day).data?.plan;
  const categories = useResolvedCategories();
  const ids = useMemo(() => (entries.data ?? []).map((log) => log.id), [entries.data]);
  const extracted = useExtracted(ids);
  const activitiesOf = useMemo(() => byLog(extracted.data?.activities), [extracted.data]);
  const tasksOf = useMemo(() => byLog(extracted.data?.tasks), [extracted.data]);
  const tagsOf = useEntryTags(ids);
  const addedOn = useAddedOn();
  const look = useEntryLook();
  const doneTasks = countDone(tasks.data);
  // Scroll to an entry only once what sits above it has loaded, or it is pushed off-screen after.
  const settled =
    tasks.isSuccess && extracted.isSuccess && dayActivities.isSuccess && categories.isSuccess;

  const title = formatLocalDate(day, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: monthOf(day).slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  });
  const isFuture = day > today;
  const nothing =
    entries.isSuccess &&
    tasks.isSuccess &&
    entries.data.length === 0 &&
    tasks.data.due.length + tasks.data.done.length + tasks.data.overdue.length === 0;

  return (
    <section aria-label={title} className="flex min-w-0 flex-1 flex-col gap-5">
      <header className="flex flex-wrap items-baseline gap-3">
        <h1 className="text-lg font-semibold">{title}</h1>
        {day === today ? (
          <span className="text-sm text-ink-muted">Today</span>
        ) : (
          <QuietButton onClick={props.onToday}>Today</QuietButton>
        )}
        <PlanMyDayButton day={day} today={today} onPlan={props.onPlan} />
      </header>

      <SummaryRow
        entries={entries.data?.length ?? 0}
        activities={dayActivities.data?.length ?? 0}
        doneTasks={doneTasks}
        dueTasks={countTasks(tasks.data, (task) => !isDone(task))}
      />

      <DailyBrief
        day={day}
        today={today}
        hasEntries={(entries.data?.length ?? 0) > 0}
        summary={
          <Summary
            entries={entries.data?.length ?? 0}
            activities={dayActivities.data ?? []}
            doneTasks={doneTasks}
            categories={categories.data}
          />
        }
      />

      {isSunday(day) && day <= today ? <WeekCard sunday={day} /> : null}

      {nothing ? (
        <p className="text-sm text-ink-muted">
          {isFuture
            ? 'Nothing due this day.'
            : day === today
              ? 'Nothing yet today. Press Ctrl+Shift+Space anywhere to add an entry.'
              : 'Nothing was logged this day.'}
        </p>
      ) : null}

      <PlanCard day={day} today={today} onPlan={props.onPlan} />

      <DayCoverageCard day={day} today={today} />

      <ChoreCard day={day} />

      {day <= today ? <ScreenTimeCard day={day} today={today} /> : null}

      {tasks.data ? (
        <DayTasks
          tasks={{
            due: notInPlan(tasks.data.due, plan),
            done: notInPlan(tasks.data.done, plan),
            overdue: notInPlan(tasks.data.overdue, plan),
          }}
        />
      ) : null}

      {entries.data && entries.data.length > 0 ? (
        <section aria-label="Entries">
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
            Entries
          </h2>
          <DayEntries look={look}>
            {entries.data.map((rawLog) => (
              <TimelineEntry
                key={rawLog.id}
                look={look}
                rawLog={rawLog}
                activities={activitiesOf.get(rawLog.id) ?? []}
                tasks={tasksOf.get(rawLog.id) ?? []}
                addedOn={addedOn(rawLog, day)}
                inView={settled && rawLog.id === props.entryInView}
                tagPaths={tagsOf(rawLog.id)}
                onOpenTag={props.onOpenTag}
              />
            ))}
          </DayEntries>
        </section>
      ) : null}
    </section>
  );
}

/** "added on 5 Nov" for an entry that shows here because it talks about this day. */
function useAddedOn() {
  const { timeZone } = useServices();
  return (rawLog: RawLog, day: string) => {
    const typedOn = localDate(rawLog.capturedAt, timeZone.current());
    return typedOn === day ? null : formatLocalDate(typedOn, { day: 'numeric', month: 'short' });
  };
}

function Summary(props: {
  entries: number;
  activities: Activity[];
  doneTasks: number;
  categories: Map<string, Category> | undefined;
}) {
  const parts: string[] = [];
  if (props.entries > 0) parts.push(props.entries === 1 ? '1 entry' : `${props.entries} entries`);
  const resolve = (id: string) => props.categories?.get(id)?.id ?? id;
  for (const category of dayCategories(props.activities, resolve)) {
    const name = props.categories?.get(category.categoryId)?.name ?? '…';
    parts.push(dayCategoryText(category, name));
  }
  if (props.doneTasks > 0) {
    parts.push(props.doneTasks === 1 ? '1 task done' : `${props.doneTasks} tasks done`);
  }
  if (parts.length === 0) return null;
  return <p className="text-sm text-ink-muted">{parts.join(' · ')}</p>;
}

function DayTasks({ tasks }: { tasks: { due: Task[]; done: Task[]; overdue: Task[] } }) {
  const groups = [
    { title: 'Due', rows: tasks.due },
    { title: 'Done', rows: tasks.done },
  ].filter((group) => group.rows.length > 0);
  if (groups.length === 0 && tasks.overdue.length === 0) return null;
  return (
    <section aria-label="Tasks" className="flex flex-col gap-3">
      {tasks.overdue.length > 0 ? <OverdueTasks rows={tasks.overdue} /> : null}
      {groups.map((group) => (
        <div key={group.title}>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-muted">
            {group.title}
          </h2>
          <ul className={`${panelClass} gap-0 [&>li]:px-4 [&>li]:py-2`}>
            {group.rows.map((task) => (
              <TaskRow key={task.id} task={task} />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/**
 * Today's overdue tasks as one line, "▸ 7 overdue", closed until opened; the choice is
 * remembered (docs/product/finding-and-using-data.md#9-added-after-the-baseline).
 */
function OverdueTasks({ rows }: { rows: Task[] }) {
  const open = useOverdueOpen().data ?? false;
  const setOpen = useSetOverdueOpen();
  return (
    <div>
      <button
        type="button"
        aria-expanded={open}
        aria-controls="overdue-tasks"
        className="mb-2 flex items-center gap-1.5 text-sm font-medium text-danger hover:underline"
        onClick={() => setOpen.mutate(!open)}
      >
        <span aria-hidden="true" className="w-3">
          {open ? '▾' : '▸'}
        </span>
        {rows.length} overdue
      </button>
      {open ? (
        <ul id="overdue-tasks" className={`${panelClass} gap-0 [&>li]:px-4 [&>li]:py-2`}>
          {rows.map((task) => (
            <TaskRow key={task.id} task={task} />
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function isDone(task: Task): boolean {
  return task.completedAt !== null;
}

/** Tasks done: the day's done list, and its due tasks that are already done. */
function countDone(tasks: { due: Task[]; done: Task[] } | undefined): number {
  return (tasks?.done.length ?? 0) + countTasks(tasks, isDone);
}

/** The day's due tasks that `match`. */
function countTasks(tasks: { due: Task[] } | undefined, match: (task: Task) => boolean): number {
  return tasks?.due.filter(match).length ?? 0;
}

function byLog<T extends { rawLogId: string | null }>(rows: T[] | undefined): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const row of rows ?? []) {
    if (!row.rawLogId) continue;
    const group = groups.get(row.rawLogId);
    if (group) group.push(row);
    else groups.set(row.rawLogId, [row]);
  }
  return groups;
}
