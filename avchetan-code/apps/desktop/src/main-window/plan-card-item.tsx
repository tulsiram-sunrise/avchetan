import { durationText, tookMinutes } from '@avchetan/core';
import { type PlannedItem, planItemDone, planItemTitle } from '@avchetan/db/sqlite';
import { useState } from 'react';
import { useAction } from '../queries/organize';
import { useServices } from '../services-context';
import { CommitField } from './commit-field';
import { lengthOf } from './plan-day-add';
import { ActionError, QuietButton } from './ui';

/** One item of a saved plan: done in one tap, and how long it took under it. */
export function PlanCardItem(props: { planned: PlannedItem; day: string; overlaps: boolean }) {
  const { planned } = props;
  const setDone = useAction('planItem.setDone');
  const done = planItemDone(planned);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex min-w-0 flex-1 items-center gap-3">
          <input
            type="checkbox"
            checked={done}
            disabled={setDone.isPending}
            onChange={(event) =>
              setDone.mutate({ id: planned.item.id, done: event.target.checked })
            }
          />
          <span className={`min-w-0 break-words ${done ? 'text-ink-muted line-through' : ''}`}>
            {planItemTitle(planned)}
          </span>
        </label>
        {props.overlaps ? <span className="text-warn">overlaps</span> : null}
      </div>
      {done ? <Took planned={planned} day={props.day} /> : null}
      <ActionError errors={[setDone.error]} />
    </div>
  );
}

/** *took about 1 h 30 min*: a guess until you correct it, and only a correction is kept. */
function Took({ planned, day }: { planned: PlannedItem; day: string }) {
  const { timeZone } = useServices();
  const setActual = useAction('planItem.setActual');
  const [editing, setEditing] = useState(false);
  const { id, actualMin } = planned.item;
  const title = planItemTitle(planned);
  const minutes = tookMinutes(planned, day, timeZone.current());
  if (minutes === null) return null;
  const save = (next: number | null) =>
    setActual.mutate({ id, minutes: next }, { onSuccess: () => setEditing(false) });
  return (
    <div className="ml-7 flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      {editing ? (
        <>
          took
          <CommitField
            type="number"
            label={`Minutes ${title} took`}
            className="w-20"
            value={String(minutes)}
            onCommit={(next) => {
              const length = lengthOf(next);
              if (length === null) return false;
              save(length);
              return true;
            }}
          />
          min
          {actualMin !== null ? (
            <QuietButton disabled={setActual.isPending} onClick={() => save(null)}>
              Forget this
            </QuietButton>
          ) : null}
          <QuietButton onClick={() => setEditing(false)}>Close</QuietButton>
        </>
      ) : (
        <button
          type="button"
          className="hover:underline"
          aria-label={`Correct how long ${title} took`}
          onClick={() => setEditing(true)}
        >
          {actualMin === null ? 'took about' : 'took'} {durationText(minutes)}
        </button>
      )}
      <ActionError errors={[setActual.error]} />
    </div>
  );
}
