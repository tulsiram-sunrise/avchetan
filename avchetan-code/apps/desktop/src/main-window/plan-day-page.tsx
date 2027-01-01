import {
  openPlanPage,
  type PlanKind,
  planDayText,
  planPageDays,
  planPageDraft,
  planPageShows,
  readIntoPlanPage,
  settlePlanPage,
  showPlanPageAs,
} from '@avchetan/core';
import { useState } from 'react';
import { usePlanMinute, usePlanSource } from '../queries/day-plan';
import { useToday } from '../queries/days';
import { PlanDayForm } from './plan-day-form';
import { PlanDayWords } from './plan-day-words';
import { PlanSchedule } from './plan-schedule';
import { ActionError, fieldClass, QuietButton } from './ui';

/** Says which kind was made of the words, and offers the other (day-planner.md). */
function WhichKind(props: { shown: PlanKind; onShow: (kind: PlanKind) => void }) {
  const schedule = props.shown === 'schedule';
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
      {schedule
        ? 'This was read as a routine that repeats.'
        : 'This was read as a plan for the day shown.'}
      <QuietButton onClick={() => props.onShow(schedule ? 'day_plan' : 'schedule')}>
        {schedule ? 'Plan one day instead' : 'Make a routine that repeats instead'}
      </QuietButton>
    </p>
  );
}

/** The title and the day, which a routine that repeats doesn't have. */
function PlanDayHeader(props: {
  days: readonly string[];
  today: string;
  replanning: boolean;
  schedule: boolean;
  onDay: (day: string) => void;
}) {
  const { days, today, replanning } = props;
  return (
    <header className="flex flex-col gap-2">
      <h1 className="text-lg font-semibold">{replanning ? 'Replan from now' : 'Plan my day'}</h1>
      {replanning ? (
        <p className="text-sm text-ink-muted">
          What is left goes into the hours that are left. What is done, on now or at a time you set
          stays where it is. Nothing changes until you save.
        </p>
      ) : null}
      {props.schedule ? null : (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Day
            <input
              type="date"
              className={fieldClass}
              min={today}
              value={days[0] ?? today}
              onChange={(event) => {
                if (event.target.value >= today) props.onDay(event.target.value);
              }}
            />
          </label>
          <span className="text-ink-muted">
            {days.map((each) => planDayText(each, today)).join(' · ')}
          </span>
        </div>
      )}
    </header>
  );
}

/**
 * *Plan my day* (docs/product/day-planner.md): what to do and when you are free, placed as you
 * type. Nothing is saved before **Save**.
 */
export function PlanDayPage(props: {
  requestedDay?: string | null;
  /** **Replan from now**: today's plan with what is left placed again. */
  replan?: boolean;
  /** What `/plan` was typed with, until this page takes it. */
  words?: string | null;
  onWordsTaken?: () => void;
  /** Saved or cancelled: back to the day. */
  onDone: (day: string) => void;
  /** A regular schedule was saved: to the routines. */
  onScheduleSaved?: () => void;
}) {
  const today = useToday();
  const [page, setPage] = useState(() => openPlanPage(props.requestedDay ?? today));
  const days = planPageDays(page, today);
  const day = days[0] ?? today;
  const source = usePlanSource(days);
  const now = usePlanMinute(day);
  const replanning = props.replan === true && day === props.requestedDay;
  if (source.data) {
    const settled = settlePlanPage(page, source.data, replanning ? now : null, {
      today,
      minute: now,
    });
    if (settled !== page) setPage(settled);
  }
  const draft = planPageDraft(page, days);
  const { schedule, inFront } = planPageShows(page);
  const notes = inFront ? [] : page.notes;

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PlanDayHeader
        days={days}
        today={today}
        replanning={replanning}
        schedule={inFront}
        onDay={(next) => setPage({ ...page, chosen: [next] })}
      />
      <PlanDayWords
        words={props.words ?? null}
        onWordsTaken={() => props.onWordsTaken?.()}
        onRead={(request) => setPage((p) => readIntoPlanPage(p, request))}
      />
      {schedule ? (
        <>
          <WhichKind
            shown={schedule.shown}
            onShow={(kind) => setPage(showPlanPageAs(page, kind))}
          />
          {/* Hidden, not gone, while the day plan shows: what you changed in it stays. */}
          <div hidden={!inFront}>
            <PlanSchedule
              // A new reading starts over.
              key={schedule.nr}
              request={schedule.request}
              onSaved={() => props.onScheduleSaved?.()}
              onCancel={() => props.onDone(day)}
            />
          </div>
        </>
      ) : null}
      {notes.length > 0 ? (
        <ul aria-label="About what was read" className="flex flex-col gap-1 text-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <ActionError errors={[source.error]} />
      {draft && source.data && !inFront ? (
        <PlanDayForm
          draft={draft}
          source={source.data}
          now={now}
          replanning={replanning}
          onDraft={(next) => setPage({ ...page, draft: next })}
          onDone={() => props.onDone(day)}
        />
      ) : null}
    </div>
  );
}
