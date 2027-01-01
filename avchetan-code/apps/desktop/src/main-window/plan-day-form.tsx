import {
  addTyped,
  changeDay,
  changeItem,
  draftToSave,
  offeredTasks,
  type PlanDraft,
  type PlanSource,
  tickOffered,
  viewDraft,
  type WriteArgs,
} from '@avchetan/core';
import { daysBetween, formatLocalDate } from '@avchetan/shared';
import { useAction } from '../queries/organize';
import { PlanDayAdd } from './plan-day-add';
import { PlanDayHours } from './plan-day-hours';
import { PlanDayOffers } from './plan-day-offers';
import { PlanDayPreview } from './plan-day-preview';
import { PlanDayLater } from './plan-day-unplaced';
import { ActionError, QuietButton } from './ui';
import { useOfferPlanUndo } from './use-undoable-plan';

const DAY_MIN = 24 * 60;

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

/** Everything about a draft that is read: adding, free hours, due tasks, the preview and Save. */
export function PlanDayForm(props: {
  draft: PlanDraft;
  source: PlanSource;
  /** The minute it is in the first day's plan. */
  now: number;
  replanning: boolean;
  onDraft: (next: PlanDraft) => void;
  onDone: () => void;
}) {
  const { draft, source, onDraft } = props;
  const { days } = draft;
  const first = days[0];
  const last = days.at(-1);
  const save = useSavePlan(props.onDone);
  if (!first || !last) return null;
  const nows = days.map(({ date }) => props.now - daysBetween(first.date, date) * DAY_MIN);
  const view = viewDraft(draft, source, nows);
  const toSave = draftToSave(view);
  const several = days.length > 1;
  const nameOf = (date: string) =>
    formatLocalDate(date, { weekday: 'short', day: 'numeric', month: 'short' });
  return (
    <>
      {days.map(({ date, plan, replace }, index) =>
        plan && plan.items.length > 0 && !props.replanning ? (
          <ExistingPlan
            key={date}
            title={several ? `${nameOf(date)} already has a plan` : 'This day already has a plan'}
            name={`existing-${date}`}
            replace={replace}
            onReplace={(next) => onDraft(changeDay(draft, index, { replace: next }))}
          />
        ) : null,
      )}
      <PlanDayAdd
        freeHours={first.freeHours}
        days={several ? days.map(({ date }) => nameOf(date)) : []}
        onAdd={(item) => {
          const added = addTyped(draft, source, item);
          onDraft(added.draft);
          return added.note;
        }}
      />
      {days.map((day, index) => (
        <PlanDayHours
          key={day.date}
          day={day}
          name={several ? nameOf(day.date) : undefined}
          onChange={(freeHours) =>
            onDraft(changeDay(draft, index, { freeHours, hoursFrom: 'given' }))
          }
        />
      ))}
      <PlanDayOffers
        day={last.date}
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
          name={several ? nameOf(each.day.date) : undefined}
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
function ExistingPlan(props: {
  title: string;
  name: string;
  replace: boolean;
  onReplace: (replace: boolean) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1 text-sm">
      <legend className="mb-1 font-medium">{props.title}</legend>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name={props.name}
          checked={!props.replace}
          onChange={() => props.onReplace(false)}
        />
        Add to it
      </label>
      <label className="flex items-center gap-2">
        <input
          type="radio"
          name={props.name}
          checked={props.replace}
          onChange={() => props.onReplace(true)}
        />
        Replace it (what is done stays, and so do its tasks)
      </label>
    </fieldset>
  );
}
