import type { Task } from '@avchetan/db/sqlite';
import { formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { panelClass, ShowMore } from './ui';

const PAGE = 8;

/** Open tasks that are overdue or due by the day, to tick; none is added by itself. */
export function PlanDayOffers(props: {
  day: string;
  offers: readonly { task: Task; ticked: boolean }[];
  onTick: (task: Task, ticked: boolean) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  if (props.offers.length === 0) return null;
  return (
    <section aria-label="Due tasks">
      <h2 className="mb-2 text-sm font-medium">Due by then: tick what goes in the plan</h2>
      <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
        {props.offers.slice(0, shown).map(({ task, ticked }) => (
          <li key={task.id}>
            <label className="flex items-center gap-3">
              <input
                type="checkbox"
                checked={ticked}
                onChange={(event) => props.onTick(task, event.target.checked)}
              />
              <span className="min-w-0 flex-1 break-words">{task.title}</span>
              {task.dueDate && task.dueDate < props.day ? (
                <span className="text-xs text-danger">
                  due {formatLocalDate(task.dueDate, { day: 'numeric', month: 'short' })}
                </span>
              ) : null}
            </label>
          </li>
        ))}
      </ul>
      <ShowMore
        shown={shown}
        total={props.offers.length}
        onMore={() => setShown((n) => n + PAGE)}
      />
    </section>
  );
}
