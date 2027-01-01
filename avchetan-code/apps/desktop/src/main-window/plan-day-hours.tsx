import {
  type DraftDay,
  HOURS_FROM_TEXT,
  hoursBetween,
  nextFreeHours,
  planTime,
} from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { CommitField } from './commit-field';
import { QuietButton } from './ui';

/** When you are free that day (docs/product/day-planner.md#free-hours). */
export function PlanDayHours(props: {
  day: DraftDay;
  /** Which day it is, when the plan has several. */
  name?: string | undefined;
  onChange: (hours: PlanHours[]) => void;
}) {
  const { freeHours, hoursFrom } = props.day;
  const set = (index: number, from: string, to: string): boolean => {
    if (!from || !to) return false;
    props.onChange(freeHours.map((each, at) => (at === index ? hoursBetween(from, to) : each)));
    return true;
  };
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm font-medium">
        Free hours{props.name ? `: ${props.name}` : ''}
      </legend>
      {freeHours.map((hours, index) => {
        const from = planTime(hours.from);
        const to = planTime(hours.to);
        const which = freeHours.length > 1 ? ` ${index + 1}` : '';
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: a stretch has no name but its place.
          <div key={index} className="flex flex-wrap items-center gap-2 text-sm">
            <CommitField
              type="time"
              label={`Free from${which}`}
              value={from}
              onCommit={(next) => set(index, next, to)}
            />
            <span>to</span>
            <CommitField
              type="time"
              label={`Free until${which}`}
              value={to}
              onCommit={(next) => set(index, from, next)}
            />
            {hours.to > 24 * 60 ? <span className="text-ink-muted">the next day</span> : null}
            <QuietButton
              label={`Remove the hours ${from} to ${to}`}
              onClick={() => props.onChange(freeHours.filter((_, at) => at !== index))}
            >
              Remove
            </QuietButton>
          </div>
        );
      })}
      <div className="flex items-center gap-3">
        <QuietButton onClick={() => props.onChange([...freeHours, nextFreeHours(freeHours)])}>
          Add hours
        </QuietButton>
        {HOURS_FROM_TEXT[hoursFrom] ? (
          <span className="text-sm text-ink-muted">{HOURS_FROM_TEXT[hoursFrom]}</span>
        ) : null}
      </div>
    </fieldset>
  );
}
