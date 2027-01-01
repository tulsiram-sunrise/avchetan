import {
  describeRoutine,
  editLine,
  type PlanRequest,
  type ScheduleDraft,
  type ScheduleRow,
  type ScheduleSource,
  scheduleToSave,
  startSchedule,
  tickLine,
  viewSchedule,
} from '@avchetan/core';
import { useState } from 'react';
import { useScheduleSource } from '../queries/day-plan';
import { useToday } from '../queries/days';
import { useAction } from '../queries/organize';
import { RoutineFieldsForm } from './routine-form';
import { ActionError, panelClass, QuietButton } from './ui';
import { useOfferScheduleUndo } from './use-undoable-plan';

/** A regular schedule to check: one line for each routine it adds or changes (day-planner.md §3). */
export function PlanSchedule(props: {
  request: PlanRequest;
  onSaved: () => void;
  onCancel: () => void;
}) {
  const source = useScheduleSource(useToday());
  return (
    <>
      <ActionError errors={[source.error]} />
      {source.data ? <ScheduleForm {...props} source={source.data} /> : null}
    </>
  );
}

function ScheduleForm(props: {
  request: PlanRequest;
  source: ScheduleSource;
  onSaved: () => void;
  onCancel: () => void;
}) {
  // What the routines were when it was read: a change from elsewhere must not redo your edits.
  const [source] = useState(props.source);
  const [draft, setDraft] = useState<ScheduleDraft>(() => startSchedule(props.request, source));
  const [editing, setEditing] = useState<string | null>(null);
  const save = useAction('routine.saveSchedule');
  const offerUndo = useOfferScheduleUndo();
  const rows = viewSchedule(draft, source);
  const lines = scheduleToSave(rows);
  const onSave = () => {
    if (!lines) return;
    save.mutate(
      { today: source.today, lines },
      {
        onSuccess: (value) => {
          offerUndo('Routines saved', value);
          props.onSaved();
        },
      },
    );
  };
  return (
    <section aria-label="The routines" className="flex flex-col gap-3">
      <p className="text-sm text-ink-muted">
        Each ticked line is saved as a routine. Times nobody said are found around the ones you
        gave.
      </p>
      <ul className={panelClass}>
        {rows.map((row) => (
          <li key={row.line.key}>
            {editing === row.line.key ? (
              <RoutineFieldsForm
                label={`Edit ${row.fields.title}`}
                initial={row.fields}
                saveLabel="OK"
                onSave={(fields) => {
                  setDraft(editLine(draft, row.line.key, row.fields, fields));
                  setEditing(null);
                }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <ScheduleLineRow
                row={row}
                onTick={(ticked) => setDraft(tickLine(draft, row.line.key, ticked))}
                onEdit={() => setEditing(row.line.key)}
              />
            )}
          </li>
        ))}
      </ul>
      <ActionError errors={[save.error]} />
      <div className="flex items-center gap-3">
        <button
          type="button"
          className="rounded-lg bg-accent px-4 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!lines || editing !== null || save.isPending}
          onClick={onSave}
        >
          Save
        </button>
        <QuietButton onClick={props.onCancel}>Cancel</QuietButton>
        {editing !== null ? (
          <span className="text-sm text-ink-muted">Finish the line you are changing first.</span>
        ) : null}
      </div>
    </section>
  );
}

/** What the line does to the routines you have, in words. */
function changeText({ line: { routine }, state }: ScheduleRow): string | null {
  if (!routine) return null;
  if (state === 'same') return 'You have this already, so nothing changes.';
  const paused = routine.pausedAt === null ? '' : ', paused; saving starts it again';
  return `Changes your routine ${routine.title}. Now: ${describeRoutine(routine)}${paused}`;
}

function ScheduleLineRow(props: {
  row: ScheduleRow;
  onTick: (ticked: boolean) => void;
  onEdit: () => void;
}) {
  const { line, fields, state, noRoom, overlaps } = props.row;
  const changes = changeText(props.row);
  const when = describeRoutine({ id: line.routine?.id ?? '', ...fields });
  return (
    <div className="flex items-start gap-3 px-4 py-2.5 text-sm">
      <label className="flex min-w-0 flex-1 items-start gap-2">
        <input
          type="checkbox"
          className="mt-1"
          checked={line.ticked && state !== 'same'}
          disabled={state === 'same'}
          onChange={(event) => props.onTick(event.target.checked)}
        />
        <span className="flex min-w-0 flex-col">
          <span>
            {fields.title}
            <span className="ml-2 rounded-full bg-surface px-2 py-0.5 text-[11px] text-ink-muted">
              {fields.kind === 'assumed' ? 'Assumed' : 'Tick off'}
            </span>
          </span>
          <span className="text-xs">{when}</span>
          {changes ? <span className="text-xs text-ink-muted">{changes}</span> : null}
          {noRoom ? (
            <span className="text-xs text-warn">
              No free time is long enough for it, so it has no time of day.
            </span>
          ) : null}
          {overlaps.length > 0 ? (
            <span className="text-xs text-warn">At the same time as {overlaps.join(', ')}</span>
          ) : null}
        </span>
      </label>
      <QuietButton label={`Edit ${fields.title}`} onClick={props.onEdit}>
        Edit
      </QuietButton>
    </div>
  );
}
