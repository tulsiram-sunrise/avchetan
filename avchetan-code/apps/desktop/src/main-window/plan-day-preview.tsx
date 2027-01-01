import {
  canMove,
  changeItem,
  type DraftDayView,
  moveItem,
  type PlanDraft,
  type PlanSource,
  planSpan,
  removeItem,
} from '@avchetan/core';
import { PlanDayItem } from './plan-day-item';
import { PlanDayUnplaced } from './plan-day-unplaced';
import { panelClass } from './ui';

/** One day of the draft as it would be saved: every change places the rest again. */
export function PlanDayPreview(props: {
  draft: PlanDraft;
  source: PlanSource;
  nows: readonly number[];
  index: number;
  view: DraftDayView;
  /** Which day it is, when the plan has several. */
  name?: string | undefined;
  onDraft: (next: PlanDraft) => void;
}) {
  const { draft, source, nows, index, view, onDraft } = props;
  const { day, rows, placed, unplaced } = view;
  const title = props.name ? `The plan: ${props.name}` : 'The plan';
  return (
    <div className="flex flex-col gap-4">
      <section aria-label={title}>
        <h2 className="mb-2 text-sm font-medium">{title}</h2>
        {rows.some(({ kind }) => kind === 'item') ? (
          <ul className={`${panelClass} gap-0 text-sm [&>li]:px-4 [&>li]:py-2`}>
            {rows.map((row) =>
              row.kind === 'item' ? (
                <PlanDayItem
                  key={row.item.key}
                  row={row}
                  freeHours={day.freeHours}
                  canUp={canMove(placed, row.item.key, -1)}
                  canDown={canMove(placed, row.item.key, 1)}
                  onMove={(by) => onDraft(moveItem(draft, source, nows, index, row.item.key, by))}
                  onChange={(change) => onDraft(changeItem(draft, row.item.key, change))}
                  onRemove={() => onDraft(removeItem(draft, row.item.key))}
                />
              ) : (
                <li
                  key={`${row.routineId}-${row.from}`}
                  className="flex flex-wrap items-center gap-3 text-ink-muted"
                >
                  <span className="font-numbers">{planSpan(row)}</span>
                  <span>{row.title}</span>
                  <span>routine</span>
                </li>
              ),
            )}
          </ul>
        ) : (
          <p className="text-sm text-ink-muted">
            {unplaced.length > 0
              ? 'Nothing fits in the free hours.'
              : 'Nothing yet. Add what you want to do, or tick a task.'}
          </p>
        )}
      </section>
      <PlanDayUnplaced
        day={day.date}
        items={unplaced}
        onChange={(key, change) => onDraft(changeItem(draft, key, change))}
        onRemove={(key) => onDraft(removeItem(draft, key))}
      />
    </div>
  );
}
