import { planBriefText } from '@avchetan/core';
import { type PlanOnDay, planItemDone } from '@avchetan/db/sqlite';
import { useDayPlan } from '../queries/day-plan';
import { useAction } from '../queries/organize';
import { useRingHere } from '../queries/settings';
import { ActionError } from './ui';

/**
 * *Notify me at each start*, for one plan (docs/product/day-planner.md#2-during-the-day). The
 * choice syncs; whether this PC rings is its own setting, so it says when it won't.
 */
export function PlanNotify(props: { plan: PlanOnDay; day: string; today: string }) {
  const { plan, day } = props;
  const change = useAction('plan.setNotify');
  const ring = useRingHere();
  if (day < props.today || plan.items.every(planItemDone)) return null;
  const on = change.isPending ? change.variables.notify : plan.plan.notify;
  return (
    <div className="mt-2 flex flex-col gap-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={on}
          disabled={change.isPending}
          onChange={(event) => change.mutate({ planDate: day, notify: event.target.checked })}
        />
        Notify me at each start
      </label>
      {on && ring.data === false ? (
        <p className="text-ink-muted">
          This PC stays quiet. To be told here too, turn on Ring for reminders on this device in
          Settings → General.
        </p>
      ) : null}
      <ActionError errors={[change.error]} />
    </div>
  );
}

/** The brief's line about the day's plan, counted as it is now. */
export function PlanLine({ day }: { day: string }) {
  const text = planBriefText(useDayPlan(day).data?.plan);
  return text ? <p className="text-sm">{text}</p> : null;
}
