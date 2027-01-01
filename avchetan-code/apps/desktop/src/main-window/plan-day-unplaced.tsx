import type { DraftItem } from '@avchetan/core';
import { addDays, formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { type ItemChange, LengthField } from './plan-day-item';
import { fieldClass, panelClass, QuietButton } from './ui';

const dayText = (day: string) =>
  formatLocalDate(day, { weekday: 'short', day: 'numeric', month: 'short' });

/** What had no room: said, never squeezed in (docs/product/day-planner.md#placing). */
export function PlanDayUnplaced(props: {
  day: string;
  items: readonly DraftItem[];
  onChange: (key: string, change: ItemChange) => void;
  onRemove: (key: string) => void;
}) {
  if (props.items.length === 0) return null;
  return (
    <section aria-label="Didn’t fit">
      <h2 className="mb-2 text-sm font-medium text-warn">Didn’t fit</h2>
      <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
        {props.items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-3">
            <span className="min-w-40 flex-1 break-words">{item.title}</span>
            <LengthField item={item} onChange={(change) => props.onChange(item.key, change)} />
            {item.taskId !== null || item.kind === 'work' ? (
              <AnotherDay
                day={props.day}
                item={item}
                onDay={(later) => props.onChange(item.key, { later })}
              />
            ) : null}
            <QuietButton label={`Remove ${item.title}`} onClick={() => props.onRemove(item.key)}>
              Remove
            </QuietButton>
          </li>
        ))}
      </ul>
      <p className="mt-1 text-sm text-ink-muted">
        Save leaves these out of the plan; a task you already have stays open. Give one fewer
        minutes, add free hours, or pick another day.
      </p>
    </section>
  );
}

/** Another day for one item. For an existing task it says that its due day changes. */
function AnotherDay(props: { day: string; item: DraftItem; onDay: (day: string) => void }) {
  const { day, item } = props;
  const [chosen, setChosen] = useState<string | null>(null);
  if (chosen === null) {
    return (
      <QuietButton
        label={`Another day for ${item.title}`}
        onClick={() => setChosen(addDays(day, 1))}
      >
        Another day…
      </QuietButton>
    );
  }
  const due = item.dueDate ? `It is due ${dayText(item.dueDate)} now. ` : '';
  return (
    <span className="flex flex-wrap items-center gap-2">
      {item.taskId !== null ? `${due}Change its due day to` : 'Make it a task due'}
      <input
        type="date"
        aria-label={`New due day of ${item.title}`}
        className={fieldClass}
        min={addDays(day, 1)}
        value={chosen}
        onChange={(event) => setChosen(event.target.value)}
      />
      <QuietButton disabled={chosen <= day} onClick={() => props.onDay(chosen)}>
        {item.taskId !== null ? 'Change it' : 'OK'}
      </QuietButton>
      <QuietButton focusOnShow onClick={() => setChosen(null)}>
        Cancel
      </QuietButton>
    </span>
  );
}

/** What goes to another day when the plan is saved. */
export function PlanDayLater(props: {
  items: readonly DraftItem[];
  onBack: (key: string) => void;
}) {
  if (props.items.length === 0) return null;
  return (
    <section aria-label="Another day">
      <h2 className="mb-2 text-sm font-medium">Another day</h2>
      <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
        {props.items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center gap-3">
            <span className="min-w-40 flex-1 break-words">{item.title}</span>
            <span className="text-ink-muted">
              {item.taskId !== null ? 'due day moves to' : 'new task due'}{' '}
              {dayText(item.later ?? '')}
            </span>
            <QuietButton
              label={`Put ${item.title} back in this plan`}
              onClick={() => props.onBack(item.key)}
            >
              Put back
            </QuietButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
