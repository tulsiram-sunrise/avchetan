import {
  planNoteText,
  readMinutes,
  readTime,
  type TypedItem,
  type TypedNote,
  timeInPlan,
} from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Chip, Field } from './parts';
import { Text } from './text';

/** One thing to do, by hand: its name, and a length and a time if you know them. */
export function PlanAdd(props: {
  freeHours: readonly PlanHours[];
  /** The days to choose from when the plan has several; none for a plan of one day. */
  days: readonly string[];
  onAdd: (item: TypedItem) => TypedNote | null;
}) {
  const [title, setTitle] = useState('');
  const [length, setLength] = useState('');
  const [time, setTime] = useState('');
  const [day, setDay] = useState<number | null>(null);
  const [note, setNote] = useState<TypedNote | null>(null);
  const at = readTime(time);
  const lengthMin = readMinutes(length);
  const problem =
    time.trim() && !at
      ? 'Write the time like 16:00.'
      : length.trim() && lengthMin === null
        ? 'Minutes are a number from 1 to 1440.'
        : null;

  const add = () => {
    setNote(
      props.onAdd({
        title,
        lengthMin,
        aiGuess: null,
        startMin: at ? timeInPlan(at, props.freeHours) : null,
        part: null,
        kind: 'work',
        day: props.days.length === 0 ? 0 : day,
      }),
    );
    setTitle('');
    setLength('');
    setTime('');
  };

  return (
    <View className="gap-3">
      <Field
        label="What do you want to do?"
        autoCapitalize="sentences"
        maxLength={500}
        placeholder="Finish the report"
        value={title}
        onChangeText={setTitle}
      />
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Field
            label="Minutes (optional)"
            keyboardType="number-pad"
            value={length}
            onChangeText={setLength}
          />
        </View>
        <View className="flex-1">
          <Field
            label="At (optional)"
            keyboardType="numbers-and-punctuation"
            placeholder="16:00"
            value={time}
            onChangeText={setTime}
          />
        </View>
      </View>
      {props.days.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          <Chip label="Any day" menu={false} active={day === null} onPress={() => setDay(null)} />
          {props.days.map((name, index) => (
            <Chip
              key={name}
              label={name}
              menu={false}
              active={day === index}
              onPress={() => setDay(index)}
            />
          ))}
        </View>
      ) : null}
      <View className="flex-row">
        <Button label="Add" disabled={!title.trim() || problem !== null} onPress={add} />
      </View>
      <Text accessibilityLiveRegion="polite" className="text-xs text-inkMuted">
        {problem ??
          (note
            ? planNoteText(note)
            : 'Leave the minutes empty and Avchetan uses what it usually takes you, or 30 minutes.')}
      </Text>
    </View>
  );
}
