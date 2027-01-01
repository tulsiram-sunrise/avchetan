import { type DraftItem, durationText, guessText, readMinutes } from '@avchetan/core';
import { addDays, formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { DayButton } from './day-button';
import { Button, Field, SectionTitle } from './parts';
import type { ItemChange } from './plan-item-editor';
import { Text } from './text';

const dayText = (day: string) =>
  formatLocalDate(day, { weekday: 'short', day: 'numeric', month: 'short' });

/** What had no room: said, never squeezed in (docs/product/day-planner.md#placing). */
export function PlanUnplaced(props: {
  day: string;
  items: readonly DraftItem[];
  editing: string | null;
  onEditing: (key: string | null) => void;
  onChange: (key: string, change: ItemChange) => void;
  onRemove: (key: string) => void;
}) {
  const { day, items, editing, onEditing, onChange } = props;
  if (items.length === 0) return null;
  return (
    <View>
      <SectionTitle title="Didn’t fit" alert />
      <View className="gap-4 px-4">
        {items.map((item) => (
          <View key={item.key} className="gap-2">
            <Text className="text-base text-ink">{item.title}</Text>
            <Text className="text-xs text-inkMuted">
              {[durationText(item.length.lengthMin), guessText(item)]
                .filter((each) => each !== null)
                .join(' · ')}
              {item.taskId !== null && item.dueDate ? ` · due ${dayText(item.dueDate)}` : ''}
            </Text>
            {editing === item.key ? (
              <MinutesEditor
                minutes={item.length.lengthMin}
                onChange={(lengthMin) => {
                  onEditing(null);
                  onChange(item.key, { length: { lengthMin, lengthSource: 'given' } });
                }}
                onClose={() => onEditing(null)}
              />
            ) : (
              <View className="flex-row flex-wrap gap-2">
                <Button
                  label="Minutes"
                  accessibilityLabel={`Change the minutes of ${item.title}`}
                  onPress={() => onEditing(item.key)}
                />
                {item.taskId !== null || item.kind === 'work' ? (
                  <DayButton
                    label="Another day"
                    accessibilityLabel={`Another day for ${item.title}`}
                    title={item.taskId !== null ? 'Change its due day to' : 'Make it a task due'}
                    first={addDays(day, 1)}
                    selected={null}
                    onPick={(later) => onChange(item.key, { later })}
                  />
                ) : null}
                <Button
                  label="Remove"
                  accessibilityLabel={`Remove ${item.title}`}
                  onPress={() => props.onRemove(item.key)}
                />
              </View>
            )}
          </View>
        ))}
        <Text className="text-xs text-inkMuted">
          Save leaves these out of the plan; a task you already have stays open. Make one shorter,
          add free hours, or pick another day.
        </Text>
      </View>
    </View>
  );
}

function MinutesEditor(props: {
  minutes: number;
  onChange: (minutes: number) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState(String(props.minutes));
  const minutes = readMinutes(text);
  return (
    <View className="gap-2">
      <Field label="Minutes" keyboardType="number-pad" value={text} onChangeText={setText} />
      <View className="flex-row gap-2">
        <Button
          primary
          label="OK"
          disabled={minutes === null}
          onPress={() => minutes !== null && props.onChange(minutes)}
        />
        <Button label="Cancel" onPress={props.onClose} />
      </View>
    </View>
  );
}

/** What goes to another day when the plan is saved. */
export function PlanLater(props: { items: readonly DraftItem[]; onBack: (key: string) => void }) {
  if (props.items.length === 0) return null;
  return (
    <View>
      <SectionTitle title="Another day" />
      {props.items.map((item) => (
        <View key={item.key} className="flex-row items-center gap-3 px-4 py-2">
          <View className="flex-1">
            <Text className="text-base text-ink">{item.title}</Text>
            <Text className="text-xs text-inkMuted">
              {item.taskId !== null ? 'due day moves to' : 'new task due'}{' '}
              {dayText(item.later ?? '')}
            </Text>
          </View>
          <Button
            label="Put back"
            accessibilityLabel={`Put ${item.title} back in this plan`}
            onPress={() => props.onBack(item.key)}
          />
        </View>
      ))}
    </View>
  );
}
