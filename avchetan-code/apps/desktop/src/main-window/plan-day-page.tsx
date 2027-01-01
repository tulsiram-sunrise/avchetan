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
import { ActionError, fieldClass } from './ui';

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

  return (
    <div className="flex max-w-3xl flex-col gap-5">
      <header className="flex flex-col gap-2">
        <h1 className="text-lg font-semibold">{replanning ? 'Replan from now' : 'Plan my day'}</h1>
        {replanning ? (
          <p className="text-sm text-ink-muted">
            What is left goes into the hours that are left. What is done, on now or at a time you
            set stays where it is. Nothing changes until you save.
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <label className="flex items-center gap-2">
            Day
            <input
              type="date"
              className={fieldClass}
              min={today}
              value={day}
              onChange={(event) => {
                if (event.target.value >= today) setChosen([event.target.value]);
              }}
            />
          </label>
          <span className="text-ink-muted">
            {days.map((each) => dayText(each, today)).join(' · ')}
          </span>
        </div>
      </header>
      <PlanDayWords
        words={props.words ?? null}
        onWordsTaken={() => props.onWordsTaken?.()}
        onRead={(request) => {
          if (request.dates.length > 0) setChosen(request.dates);
          apply(request);
        }}
      />
      {notes.length > 0 ? (
        <ul aria-label="About what was read" className="flex flex-col gap-1 text-sm">
          {notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <ActionError errors={[source.error]} />
      {draft && source.data ? (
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
