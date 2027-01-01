import {
  addTyped,
  changeDay,
  changeItem,
  draftToSave,
  moveDraft,
  offeredTasks,
  type PlanDraft,
  type PlanSource,
  replanDraft,
  startDraft,
  tickOffered,
  viewDraft,
  type WriteArgs,
} from '@avchetan/core';
import { addDays, formatLocalDate } from '@avchetan/shared';
import { useMemo, useState } from 'react';
import { usePlanMinute, usePlanSource } from '../queries/day-plan';
import { useToday } from '../queries/days';
import { useAction } from '../queries/organize';
import { PlanDayAdd } from './plan-day-add';
import { PlanDayHours } from './plan-day-hours';
import { PlanDayOffers } from './plan-day-offers';
import { PlanDayPreview } from './plan-day-preview';
import { PlanDayLater } from './plan-day-unplaced';
import { ActionError, fieldClass, QuietButton } from './ui';
import { useOfferPlanUndo } from './use-undoable-plan';

const dayText = (day: string, today: string) => {
  const date = formatLocalDate(day, { weekday: 'long', day: 'numeric', month: 'long' });
  if (day === today) return `today, ${date}`;
  return day === addDays(today, 1) ? `tomorrow, ${date}` : date;
};

/**
 * *Plan my day* (docs/product/day-planner.md): what to do and when you are free, placed as you
 * type. Nothing is saved before **Save**.
 */
export function PlanDayPage(props: {
  requestedDay?: string | null;
  /** **Replan from now**: today's plan with what is left placed again. */
  replan?: boolean;
  /** Saved or cancelled: back to the day. */
  onDone: (day: string) => void;
}) {
  const today = useToday();
  const [chosen, setChosen] = useState(props.requestedDay ?? today);
  // Yesterday's plan can't be made any more, also when midnight passes with the page open.
  const day = chosen < today ? today : chosen;
  const dates = useMemo(() => [day], [day]);
  const source = usePlanSource(dates);
  const now = usePlanMinute(day);
  const replanning = props.replan === true && day === props.requestedDay;
  const [draft, setDraft] = useState<PlanDraft | null>(null);

  // The draft follows the day shown, once that day is read.
  if (source.data && draft?.days[0]?.date !== day) {
    const started = draft ? moveDraft(draft, source.data) : startDraft(source.data);
    setDraft(replanning && !draft ? replanDraft(started, 0, now) : started);
  }
  const ready = source.data && draft?.days[0]?.date === day;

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
                if (event.target.value >= today) setChosen(event.target.value);
              }}
            />
          </label>
          <span className="text-ink-muted">{dayText(day, today)}</span>
        </div>
      </header>
      <ActionError errors={[source.error]} />
      {ready ? (
        <PlanForm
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

function useSavePlan(onDone: () => void) {
  const save = useAction('plan.save');
  const offerUndo = useOfferPlanUndo();
  const run = (args: WriteArgs<'plan.save'>) =>
    save.mutate(args, {
      onSuccess: (value) => {
        offerUndo('Plan saved', value);
        onDone();
      },
    });
  return { run, error: save.error, isPending: save.isPending };
}

function PlanForm(props: {
  draft: PlanDraft;
  source: PlanSource;
  now: number;
  replanning: boolean;
  onDraft: (next: PlanDraft) => void;
  onDone: () => void;
}) {
  const { draft, source, onDraft } = props;
  const [first] = draft.days;
  const nows = [props.now];
  const view = viewDraft(draft, source, nows);
  const toSave = draftToSave(view);
  const save = useSavePlan(props.onDone);
  if (!first) return null;
  return (
    <>
      {first.plan && first.plan.items.length > 0 && !props.replanning ? (
        <ExistingPlan
          replace={first.replace}
          onReplace={(replace) => onDraft(changeDay(draft, 0, { replace }))}
        />
      ) : null}
      <PlanDayAdd
        freeHours={first.freeHours}
        onAdd={(item) => {
          const added = addTyped(draft, source, item);
          onDraft(added.draft);
          return added.note;
        }}
      />
      <PlanDayHours
        day={first}
        onChange={(freeHours) => onDraft(changeDay(draft, 0, { freeHours, hoursFrom: 'given' }))}
      />
      <PlanDayOffers
        day={first.date}
        offers={offeredTasks(draft, source)}
        onTick={(task, ticked) => onDraft(tickOffered(draft, source, task, ticked))}
      />
      {view.days.map((each, index) => (
        <PlanDayPreview
          key={each.day.date}
          draft={draft}
          source={source}
          nows={nows}
          index={index}
          view={each}
          onDraft={onDraft}
        />
      ))}
      <PlanDayLater
        items={view.later}
        onBack={(key) => onDraft(changeItem(draft, key, { later: null }))}
      />
      <ActionError errors={[save.error]} />
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="rounded-lg bg-accent px-4 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!toSave || save.isPending}
          onClick={() => toSave && save.run(toSave)}
        >
          Save
        </button>
        <QuietButton onClick={props.onDone}>Cancel</QuietButton>
      </div>
    </>
  );
}

/** The day has a plan already: new things go around it, or take its place. */
function ExistingPlan(props: { replace: boolean; onReplace: (replace: boolean) => void }) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm">
      <legend className="mb-1 font-medium">This day already has a plan</legend>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name="existing-plan"
          checked={!props.replace}
          onChange={() => props.onReplace(false)}
        />
        Add to it
      </label>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name="existing-plan"
          checked={props.replace}
          onChange={() => props.onReplace(true)}
        />
        Replace it (what is done stays, and so do its tasks)
      </label>
    </fieldset>
  );
}
