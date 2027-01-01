import {
  type DraftDay,
  HOURS_FROM_TEXT,
  hoursBetween,
  nextFreeHours,
  planTime,
  readTime,
} from '@avchetan/core';
import type { PlanHours } from '@avchetan/db';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Field, SectionTitle } from './parts';
import { Text } from './text';

/** What the page calls one of a day's free hours while it is open for changes. */
export const hoursKey = (day: string, index: number) => `hours-${day}-${index}`;

/** When you are free that day (docs/product/day-planner.md#free-hours). */
export function PlanHoursList(props: {
  day: DraftDay;
  /** Which day it is, when the plan has several. */
  name?: string | undefined;
  /** What is open for changes on the page: one thing at a time. */
  editing: string | null;
  onEditing: (key: string | null) => void;
  onChange: (hours: PlanHours[]) => void;
}) {
  const { day, onEditing } = props;
  const { freeHours, hoursFrom } = day;
  const keyOf = (index: number) => hoursKey(day.date, index);
  return (
    <View>
      <SectionTitle title={`Free hours${props.name ? `: ${props.name}` : ''}`} />
      <View className="gap-3 px-4">
        {freeHours.map((hours, index) => {
          const text = `${planTime(hours.from)}–${planTime(hours.to)}`;
          return props.editing === keyOf(index) ? (
            <HoursEditor
              key={keyOf(index)}
              hours={hours}
              onChange={(next) => {
                onEditing(null);
                props.onChange(
                  next === null
                    ? freeHours.filter((_, at) => at !== index)
                    : freeHours.map((each, at) => (at === index ? next : each)),
                );
              }}
              onClose={() => onEditing(null)}
            />
          ) : (
            <View key={keyOf(index)} className="flex-row items-center gap-3">
              <Text font="numbers" className="flex-1 text-base text-ink">
                {text}
                {hours.to > 24 * 60 ? ' the next day' : ''}
              </Text>
              <Button
                label="Change"
                accessibilityLabel={`Change the free hours ${text}`}
                onPress={() => onEditing(keyOf(index))}
              />
            </View>
          );
        })}
        {HOURS_FROM_TEXT[hoursFrom] ? (
          <Text className="text-sm text-inkMuted">{HOURS_FROM_TEXT[hoursFrom]}</Text>
        ) : null}
        <View className="flex-row">
          <Button
            label="Add hours"
            onPress={() => props.onChange([...freeHours, nextFreeHours(freeHours)])}
          />
        </View>
      </View>
    </View>
  );
}

function HoursEditor(props: {
  hours: PlanHours;
  /** Null removes them. */
  onChange: (hours: PlanHours | null) => void;
  onClose: () => void;
}) {
  const [from, setFrom] = useState(planTime(props.hours.from));
  const [to, setTo] = useState(planTime(props.hours.to));
  const start = readTime(from);
  const end = readTime(to);
  return (
    <View className="gap-3">
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Field
            label="Free from"
            keyboardType="numbers-and-punctuation"
            value={from}
            onChangeText={setFrom}
          />
        </View>
        <View className="flex-1">
          <Field
            label="Free until"
            keyboardType="numbers-and-punctuation"
            value={to}
            onChangeText={setTo}
          />
        </View>
      </View>
      {start && end ? null : (
        <Text className="text-sm text-danger">Write both times like 16:00.</Text>
      )}
      <View className="flex-row flex-wrap gap-2">
        <Button
          primary
          label="OK"
          disabled={!start || !end}
          onPress={() => start && end && props.onChange(hoursBetween(start, end))}
        />
        <Button label="Remove" onPress={() => props.onChange(null)} />
        <Button label="Cancel" onPress={props.onClose} />
      </View>
    </View>
  );
}
