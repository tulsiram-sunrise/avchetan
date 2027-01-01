import {
  editLine,
  type PlanRequest,
  type ScheduleRow,
  type ScheduleSource,
  scheduleChangeText,
  scheduleLineText,
  scheduleToSave,
  startSchedule,
  tickLine,
  viewSchedule,
} from '@avchetan/core';
import { useState } from 'react';
import { View } from 'react-native';
import { useScheduleSource } from '../queries/day-plan';
import { useToday } from '../queries/days';
import { useAction } from '../queries/entries';
import { CheckRow } from './check-row';
import { Button, Failure } from './parts';
import { SaveBar } from './plan-form';
import { RoutineFieldsForm } from './routine-fields';
import { Text } from './text';
import { useOfferScheduleUndo } from './use-undoable-plan';

type Props = { request: PlanRequest; onSaved: () => void; onCancel: () => void };

/** A regular schedule to check: one line for each routine it adds or changes (day-planner.md §3). */
export function PlanSchedule(props: Props) {
  const source = useScheduleSource(useToday());
  if (!source.data) return <Failure error={source.error} />;
  return <ScheduleForm {...props} source={source.data} />;
}

function ScheduleForm(props: Props & { source: ScheduleSource }) {
  // What the routines were when it was read: a change from elsewhere must not redo your edits.
  const [source] = useState(props.source);
  const [draft, setDraft] = useState(() => startSchedule(props.request, source));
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
        onSuccess: (before) => {
          offerUndo('Routines saved', before);
          props.onSaved();
        },
      },
    );
  };
  return (
    <View className="gap-3">
      <Text className="px-4 text-sm text-inkMuted">
        Each ticked line is saved as a routine. Times nobody said are found around the ones you
        gave.
      </Text>
      {rows.map((row) =>
        editing === row.line.key ? (
          <View key={row.line.key} className="border-y border-line bg-surfaceRaised p-4">
            <RoutineFieldsForm
              initial={row.fields}
              saveLabel="OK"
              onSave={(fields) => {
                setDraft(editLine(draft, row.line.key, row.fields, fields));
                setEditing(null);
              }}
              onCancel={() => setEditing(null)}
            />
          </View>
        ) : (
          <ScheduleLine
            key={row.line.key}
            row={row}
            onTick={(ticked) => setDraft(tickLine(draft, row.line.key, ticked))}
            onEdit={() => setEditing(row.line.key)}
          />
        ),
      )}
      <SaveBar
        disabled={!lines || save.isPending}
        editing={editing !== null}
        error={save.error}
        onSave={onSave}
        onCancel={props.onCancel}
      />
    </View>
  );
}

function ScheduleLine(props: {
  row: ScheduleRow;
  onTick: (ticked: boolean) => void;
  onEdit: () => void;
}) {
  const { line, fields, state, noRoom, overlaps } = props.row;
  const changes = scheduleChangeText(props.row);
  return (
    <View className="flex-row items-start gap-3 px-4 py-1">
      <CheckRow
        label={fields.title}
        checked={line.ticked && state !== 'same'}
        disabled={state === 'same'}
        onToggle={props.onTick}
      >
        <Text className="text-sm text-ink">{scheduleLineText(props.row)}</Text>
        <Text className="text-xs text-inkMuted">
          {fields.kind === 'assumed' ? 'Assumed' : 'Tick it off'}
        </Text>
        {changes ? <Text className="text-xs text-inkMuted">{changes}</Text> : null}
        {noRoom ? (
          <Text className="text-xs text-warn">
            No free time is long enough for it, so it has no time of day.
          </Text>
        ) : null}
        {overlaps.length > 0 ? (
          <Text className="text-xs text-warn">At the same time as {overlaps.join(', ')}</Text>
        ) : null}
      </CheckRow>
      <Button label="Edit" accessibilityLabel={`Edit ${fields.title}`} onPress={props.onEdit} />
    </View>
  );
}
