import { type DraftItem, planSpan, planTime, type TimetableRow, timeInPlan } from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { CommitField } from './commit-field';
import { lengthOf } from './plan-day-add';
import { fieldClass, QuietButton } from './ui';

export type ItemChange = Partial<
  Pick<DraftItem, 'title' | 'kind' | 'length' | 'startMin' | 'fixed' | 'later'>
>;

/** Where a length nobody gave comes from. */
function guessText({ length: { lengthSource } }: DraftItem): string | null {
  if (lengthSource === 'given') return null;
  return lengthSource === 'usual' ? '~ your usual' : '~ a guess';
}

/** An item's length, in minutes. */
export function LengthField(props: { item: DraftItem; onChange: (change: ItemChange) => void }) {
  const { item } = props;
  const guess = guessText(item);
  return (
    <span className="flex items-center gap-1">
      <CommitField
        type="number"
        label={`Minutes for ${item.title}`}
        className="w-20"
        step={5}
        value={String(item.length.lengthMin)}
        onCommit={(next) => {
          const lengthMin = lengthOf(next);
          if (lengthMin === null) return false;
          props.onChange({ length: { lengthMin, lengthSource: 'given' } });
          return true;
        }}
      />
      min
      {guess ? <span className="text-ink-muted">{guess}</span> : null}
    </span>
  );
}

/** Whether a new item becomes a task when the plan is saved. */
function KindField(props: { item: DraftItem; onChange: (change: ItemChange) => void }) {
  const { item } = props;
  if (item.taskId !== null) return <span className="text-ink-muted">your task</span>;
  if (item.itemId !== null) return null;
  return (
    <select
      aria-label={`What ${item.title} is`}
      className={fieldClass}
      value={item.kind}
      onChange={(event) =>
        props.onChange({ kind: event.target.value === 'work' ? 'work' : 'break' })
      }
    >
      <option value="work">New task</option>
      <option value="break">Only in the plan</option>
    </select>
  );
}

/** One placed item in the preview, with all that can be changed about it. */
export function PlanDayItem(props: {
  row: Extract<TimetableRow<DraftItem>, { kind: 'item' }>;
  freeHours: readonly PlanHours[];
  canUp: boolean;
  canDown: boolean;
  onMove: (by: -1 | 1) => void;
  onChange: (change: ItemChange) => void;
  onRemove: () => void;
}) {
  const { item, overlaps } = props.row;
  if (item.done) {
    return (
      <li className="flex flex-wrap items-center gap-3 text-ink-muted">
        <span className="font-numbers">{planSpan(props.row)}</span>
        <span className="line-through">{item.title}</span>
        <span>done</span>
      </li>
    );
  }
  return (
    <li className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <span className="font-numbers">{planSpan(props.row)}</span>
        {item.taskId === null ? (
          <CommitField
            type="text"
            label={`Name of ${item.title}`}
            className="min-w-40 flex-1"
            value={item.title}
            onCommit={(next) => {
              if (!next.trim()) return false;
              props.onChange({ title: next.trim() });
              return true;
            }}
          />
        ) : (
          <span className="min-w-40 flex-1 break-words">{item.title}</span>
        )}
        <KindField item={item} onChange={props.onChange} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex items-center gap-1">
          at
          <CommitField
            type="time"
            label={`Time of ${item.title}`}
            value={planTime(props.row.from)}
            onCommit={(next) => {
              if (!next) return false;
              props.onChange({ startMin: timeInPlan(next, props.freeHours), fixed: true });
              return true;
            }}
          />
        </span>
        <LengthField item={item} onChange={props.onChange} />
        <QuietButton
          label={`Move ${item.title} up`}
          disabled={!props.canUp}
          onClick={() => props.onMove(-1)}
        >
          ↑
        </QuietButton>
        <QuietButton
          label={`Move ${item.title} down`}
          disabled={!props.canDown}
          onClick={() => props.onMove(1)}
        >
          ↓
        </QuietButton>
        {item.startMin !== null ? (
          <QuietButton
            label={`Let Avchetan choose the time of ${item.title}`}
            onClick={() => props.onChange({ startMin: null, fixed: false })}
          >
            Any time
          </QuietButton>
        ) : null}
        <QuietButton label={`Remove ${item.title}`} onClick={props.onRemove}>
          Remove
        </QuietButton>
      </div>
      {overlaps ? <p className="text-warn">Overlaps something else at that time.</p> : null}
    </li>
  );
}
