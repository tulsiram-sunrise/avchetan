import { durationText, planSpan, planTimetable, type TimetableRow } from '@avchetan/core';
import { type PlannedItem, planItemDone } from '@avchetan/db/sqlite';
import { useDayPlan, usePlanMinute } from '../queries/day-plan';
import { useAction } from '../queries/organize';
import { PlanCardItem } from './plan-card-item';
import { PlanNotify } from './plan-notify';
import { ActionError, panelClass, QuietButton } from './ui';
import { useOfferPlanUndo } from './use-undoable-plan';

/** Opens *Plan my day* for a day that has no plan; days gone by aren't planned. */
export function PlanMyDayButton(props: { day: string; today: string; onPlan: () => void }) {
  const plan = useDayPlan(props.day);
  if (props.day < props.today || !plan.isSuccess || plan.data.plan?.items.length) return null;
  return (
    <QuietButton onClick={() => props.onPlan()}>
      {props.day === props.today ? 'Plan my day' : 'Plan this day'}
    </QuietButton>
  );
}

/**
 * The day's plan, with its routines drawn in and what is on now marked
 * (docs/product/day-planner.md#2-during-the-day). Nothing shows on a day without one.
 */
export function PlanCard(props: {
  day: string;
  today: string;
  onPlan: (replan?: boolean) => void;
}) {
  const { day, today } = props;
  const query = useDayPlan(day);
  const now = usePlanMinute(day);
  const plan = query.data?.plan;
  if (!query.data || !plan || plan.items.length === 0) return null;
  const doneCount = plan.items.filter(planItemDone).length;
  return (
    <section aria-label="Plan">
      <div className="mb-2 flex flex-wrap items-center gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Plan · {doneCount} of {plan.items.length} done
        </h2>
        {day === today && doneCount < plan.items.length ? (
          <QuietButton onClick={() => props.onPlan(true)}>Replan from now</QuietButton>
        ) : null}
        {day >= today ? (
          <QuietButton onClick={() => props.onPlan()}>Change the plan</QuietButton>
        ) : null}
        <RemovePlan day={day} />
      </div>
      <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
        {planTimetable(plan, query.data.hours.blocked, now).map((row) => (
          <PlanRow
            key={row.kind === 'item' ? row.item.item.id : `${row.routineId}-${row.from}`}
            row={row}
            day={day}
          />
        ))}
      </ul>
      <PlanNotify plan={plan} day={day} today={today} />
    </section>
  );
}

/** Takes the plan away at once, with Undo; its tasks stay. */
function RemovePlan({ day }: { day: string }) {
  const remove = useAction('plan.remove');
  const offerUndo = useOfferPlanUndo();
  const run = () =>
    remove.mutate(
      { planDate: day },
      { onSuccess: (value) => offerUndo('Plan removed. Its tasks stay.', value) },
    );
  return (
    <>
      <QuietButton disabled={remove.isPending} onClick={run}>
        Remove plan
      </QuietButton>
      <ActionError errors={[remove.error]} />
    </>
  );
}

function PlanRow({ row, day }: { row: TimetableRow<PlannedItem>; day: string }) {
  return (
    <li
      aria-current={row.current ? 'time' : undefined}
      className={`flex flex-wrap items-baseline gap-3 ${row.current ? 'bg-accent/10' : ''}`}
    >
      <span className="font-numbers text-ink-muted">{planSpan(row)}</span>
      {row.kind === 'item' ? (
        <PlanCardItem planned={row.item} day={day} overlaps={row.overlaps} />
      ) : (
        <span className="min-w-0 flex-1 break-words text-ink-muted">{row.title}</span>
      )}
      {row.current ? <span className="font-medium text-accent">now</span> : null}
      <span className="text-ink-muted">
        {row.kind === 'routine' ? 'routine' : durationText(row.to - row.from)}
      </span>
    </li>
  );
}
