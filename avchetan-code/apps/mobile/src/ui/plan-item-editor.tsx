import { type DraftItem, planTime, readMinutes, readTime, timeInPlan } from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Field } from './parts';
import { Text } from './text';

export type ItemChange = Partial<
  Pick<DraftItem, 'title' | 'kind' | 'length' | 'startMin' | 'fixed' | 'later'>
>;

/** What the fields change, or what is wrong with them. Untouched fields change nothing. */
function changeOf(
  item: DraftItem,
  from: number,
  freeHours: readonly PlanHours[],
  typed: { title: string; time: string; minutes: string },
): { change: ItemChange } | { problem: string } {
  const title = typed.title.trim();
  if (!title) return { problem: 'Give it a name.' };
  const at = readTime(typed.time);
  if (!at) return { problem: 'Write the time like 16:00.' };
  const lengthMin = readMinutes(typed.minutes);
  if (lengthMin === null) return { problem: 'Minutes are a number from 1 to 1440.' };
  return {
    change: {
      ...(title === item.title ? {} : { title }),
      ...(at === planTime(from) ? {} : { startMin: timeInPlan(at, freeHours), fixed: true }),
      ...(lengthMin === item.length.lengthMin
        ? {}
        : { length: { lengthMin, lengthSource: 'given' as const } }),
    },
  };
}

/** One placed item, open for changes (docs/product/day-planner.md#the-preview). */
export function PlanItemEditor(props: {
  item: DraftItem;
  /** Where it is placed. */
  from: number;
  freeHours: readonly PlanHours[];
  canUp: boolean;
  canDown: boolean;
  onMove: (by: -1 | 1) => void;
  onChange: (change: ItemChange) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { item, from, onChange } = props;
  const [title, setTitle] = useState(item.title);
  const [time, setTime] = useState(planTime(from));
  const [minutes, setMinutes] = useState(String(item.length.lengthMin));
  // Moving it changes its time while this is open.
  useEffect(() => setTime(planTime(from)), [from]);
  const typed = changeOf(item, from, props.freeHours, { title, time, minutes });
  const problem = 'problem' in typed ? typed.problem : null;
  return (
    <View className="gap-3 border-b border-line bg-surfaceRaised p-4">
      {item.taskId === null ? (
        <Field label="Name" autoCapitalize="sentences" value={title} onChangeText={setTitle} />
      ) : (
        <View>
          <Text className="text-base text-ink">{item.title}</Text>
          <Text className="text-xs text-inkMuted">Your task. Rename it under Tasks.</Text>
        </View>
      )}
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Field
            label="Starts at"
            keyboardType="numbers-and-punctuation"
            value={time}
            onChangeText={setTime}
          />
        </View>
        <View className="flex-1">
          <Field
            label="Minutes"
            keyboardType="number-pad"
            value={minutes}
            onChangeText={setMinutes}
          />
        </View>
      </View>
      {item.taskId === null && item.itemId === null ? (
        <View className="flex-row flex-wrap gap-2">
          <Chip
            label="New task"
            menu={false}
            active={item.kind === 'work'}
            onPress={() => onChange({ kind: 'work' })}
          />
          <Chip
            label="Only in the plan"
            menu={false}
            active={item.kind === 'break'}
            onPress={() => onChange({ kind: 'break' })}
          />
        </View>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button label="↑ Earlier" disabled={!props.canUp} onPress={() => props.onMove(-1)} />
        <Button label="↓ Later" disabled={!props.canDown} onPress={() => props.onMove(1)} />
        {item.startMin !== null ? (
          <Button
            label="Any time"
            accessibilityLabel="Let Avchetan choose its time"
            onPress={() => onChange({ startMin: null, fixed: false })}
          />
        ) : null}
      </View>
      {problem ? <Text className="text-sm text-danger">{problem}</Text> : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          primary
          label="OK"
          disabled={problem !== null}
          onPress={() => {
            if ('change' in typed) onChange(typed.change);
            props.onClose();
          }}
        />
        <Button label="Remove" onPress={props.onRemove} />
        <Button label="Cancel" onPress={props.onClose} />
      </View>
    </View>
  );
}
