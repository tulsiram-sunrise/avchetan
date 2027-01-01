import { durationText, planSpan, planTimetable, type TimetableRow } from '@avchetan/core';
import { type PlannedItem, planItemDone, planItemTitle } from '@avchetan/db/sqlite';
import { useDayPlan, usePlanMinute } from '../queries/day-plan';
import { panelClass, QuietButton } from './ui';

/** Opens *Plan my day* for a day that has no plan; days gone by aren't planned. */
export function PlanMyDayButton(props: { day: string; today: string; onPlan: () => void }) {
  const plan = useDayPlan(props.day);
  if (props.day < props.today || !plan.isSuccess || plan.data.plan?.items.length) return null;
  return (
    <QuietButton onClick={props.onPlan}>
      {props.day === props.today ? 'Plan my day' : 'Plan this day'}
    </QuietButton>
  );
}

/**
 * The day's plan, with its routines drawn in and what is on now marked
 * (docs/product/day-planner.md#2-during-the-day). Nothing shows on a day without one.
 */
export function PlanCard(props: { day: string; today: string; onPlan: () => void }) {
  const { day, today } = props;
  const query = useDayPlan(day);
  const now = usePlanMinute(day);
  const plan = query.data?.plan;
  if (!query.data || !plan || plan.items.length === 0) return null;
  const doneCount = plan.items.filter(planItemDone).length;
  return (
    <section aria-label="Plan">
      <div className="mb-2 flex items-center gap-3">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-muted">
          Plan · {doneCount} of {plan.items.length} done
        </h2>
        {day >= today ? <QuietButton onClick={props.onPlan}>Change the plan</QuietButton> : null}
      </div>
      <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
        {planTimetable(plan, query.data.hours.blocked, now).map((row) => (
          <PlanRow
            key={row.kind === 'item' ? row.item.item.id : `${row.routineId}-${row.from}`}
            row={row}
          />
        ))}
      </ul>
    </section>
  );
}

function PlanRow({ row }: { row: TimetableRow<PlannedItem> }) {
  return (
    <li
      aria-current={row.current ? 'time' : undefined}
      className={`flex flex-wrap items-center gap-3 ${row.current ? 'bg-accent/10' : ''}`}
    >
      <span className="font-numbers text-ink-muted">{planSpan(row)}</span>
      {row.kind === 'item' ? (
        <ItemText item={row.item} overlaps={row.overlaps} />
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

function ItemText({ item, overlaps }: { item: PlannedItem; overlaps: boolean }) {
  const look = planItemDone(item) ? 'text-ink-muted line-through' : '';
  return (
    <>
      <span className={`min-w-0 flex-1 break-words ${look}`}>{planItemTitle(item)}</span>
      {overlaps ? <span className="text-warn">overlaps</span> : null}
    </>
  );
}
