import { planBreakChoices, planBreakLabel } from '@avchetan/core';
import { usePlanBreak } from '../queries/day-plan';
import { useAction } from '../queries/organize';
import { ActionError, fieldClass } from './ui';

/** The pause after an item of an hour or more (docs/product/day-planner.md#placing); synced. */
export function PlanBreakSetting() {
  const current = usePlanBreak();
  const set = useAction('plan.setBreak');
  return (
    <section aria-label="Day planner" className="flex flex-col gap-1">
      <label className="flex items-center gap-2 text-sm">
        Breaks in a day plan
        <select
          className={fieldClass}
          value={current.data ?? ''}
          disabled={!current.isSuccess || set.isPending}
          onChange={(event) => set.mutate({ minutes: Number(event.target.value) })}
        >
          {planBreakChoices(current.data ?? 0).map((minutes) => (
            <option key={minutes} value={minutes}>
              {planBreakLabel(minutes)}
            </option>
          ))}
        </select>
      </label>
      <p className="text-sm text-ink-muted">
        The day planner leaves this much after anything of an hour or more. On all your devices.
      </p>
      <ActionError errors={[current.error, set.error]} />
    </section>
  );
}
