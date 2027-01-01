import {
  applyPlanRequest,
  moveDraft,
  type PlanDraft,
  type PlanRequest,
  type PlanSource,
  replanDraft,
  startDraft,
} from '@avchetan/core';
import { addDays, formatLocalDate } from '@avchetan/shared';
import { useMemo, useState } from 'react';
import { usePlanMinute, usePlanSource } from '../queries/day-plan';
import { useToday } from '../queries/days';
import { noteText } from './plan-day-add';
import { PlanDayForm } from './plan-day-form';
import { PlanDayWords } from './plan-day-words';
import { PlanSchedule } from './plan-schedule';
import { ActionError, fieldClass, QuietButton } from './ui';

const dayText = (day: string, today: string) => {
  const date = formatLocalDate(day, { weekday: 'long', day: 'numeric', month: 'long' });
  if (day === today) return `today, ${date}`;
  return day === addDays(today, 1) ? `tomorrow, ${date}` : date;
};

const isFor = (draft: PlanDraft | null, days: readonly string[]): draft is PlanDraft =>
  draft?.days.map(({ date }) => date).join() === days.join();

/** The draft for the days shown, and what the AI read put into it once those days are loaded. */
function usePlanDraft(options: {
  days: readonly string[];
  source: PlanSource | undefined;
  /** Starts with today's plan replanned from this minute; null for any other draft. */
  replanFrom: number | null;
}) {
  const { days, source, replanFrom } = options;
  const [draft, setDraft] = useState<PlanDraft | null>(null);
  const [waiting, setWaiting] = useState<PlanRequest | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  if (source && !isFor(draft, days)) {
    const started = draft ? moveDraft(draft, source) : startDraft(source);
    setDraft(replanFrom !== null && !draft ? replanDraft(started, 0, replanFrom) : started);
  } else if (source && draft && waiting) {
    const applied = applyPlanRequest(draft, source, waiting);
    setDraft(applied.draft);
    setNotes([...waiting.notes, ...applied.notes.map(noteText)]);
    setWaiting(null);
  }
  return { draft: isFor(draft, days) ? draft : null, setDraft, notes, apply: setWaiting };
}

type Kind = PlanRequest['kind'];

/** What was read last, and whether the page shows it as a day plan or as a regular schedule. */
function useReading(putInPlan: (request: PlanRequest) => void) {
  const [reading, setReading] = useState<{
    request: PlanRequest;
    shown: Kind;
    /** It is in the day plan already, so showing that again must not add it twice. */
    inPlan: boolean;
    /** Counts readings. */
    nr: number;
  } | null>(null);
  const show = (request: PlanRequest, shown: Kind, inPlan: boolean, nr: number) => {
    if (shown === 'day_plan' && !inPlan) putInPlan(request);
    setReading({ request, shown, inPlan: inPlan || shown === 'day_plan', nr });
  };
  return {
    reading,
    onRead: (request: PlanRequest) => show(request, request.kind, false, (reading?.nr ?? 0) + 1),
    showAs: (kind: Kind) => reading && show(reading.request, kind, reading.inPlan, reading.nr),
  };
}

/** Says which kind was made of the words, and offers the other (day-planner.md). */
function WhichKind(props: { shown: Kind; onShow: (kind: Kind) => void }) {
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
            {days.map((each) => dayText(each, today)).join(' · ')}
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
  const [chosen, setChosen] = useState<readonly string[]>([props.requestedDay ?? today]);
  // Yesterday's plan can't be made any more, also when midnight passes with the page open.
  const days = useMemo(() => {
    const coming = chosen.filter((each) => each >= today);
    return coming.length > 0 ? coming : [today];
  }, [chosen, today]);
  const day = days[0] ?? today;
  const source = usePlanSource(days);
  const now = usePlanMinute(day);
  const replanning = props.replan === true && day === props.requestedDay;
  const { draft, setDraft, notes, apply } = usePlanDraft({
    days,
    source: source.data,
    replanFrom: replanning ? now : null,
  });
  const { reading, onRead, showAs } = useReading((request) => {
    if (request.dates.length > 0) setChosen(request.dates);
    apply(request);
  });
  const schedule = reading?.shown === 'schedule';

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <PlanDayHeader
        days={days}
        today={today}
        replanning={replanning}
        schedule={schedule}
        onDay={(next) => setChosen([next])}
      />
      <PlanDayWords
        words={props.words ?? null}
        onWordsTaken={() => props.onWordsTaken?.()}
        onRead={onRead}
      />
      {reading && reading.request.items.length > 0 ? (
        <WhichKind shown={reading.shown} onShow={showAs} />
      ) : null}
      {reading && reading.request.items.length > 0 ? (
        // Hidden, not gone, while the day plan shows: what you changed in it stays.
        <div hidden={!schedule}>
          <PlanSchedule
            // A new reading starts over.
            key={reading.nr}
            request={reading.request}
            onSaved={() => props.onScheduleSaved?.()}
            onCancel={() => props.onDone(day)}
          />
        </div>
      ) : null}
      {notes.length > 0 && !schedule ? (
        <ul aria-label="About what was read" className="flex flex-col gap-1 text-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <ActionError errors={[source.error]} />
      {draft && source.data && !schedule ? (
        <PlanDayForm
          draft={draft}
          source={source.data}
          now={now}
          replanning={replanning}
          onDraft={setDraft}
          onDone={() => props.onDone(day)}
        />
      ) : null}
    </div>
  );
}
