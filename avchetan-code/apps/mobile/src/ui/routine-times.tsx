import { Switch, View } from 'react-native';
import { Field } from './parts';
import { Text } from './text';

export type RoutineTimesState = {
  timed: boolean;
  windowStart: string;
  windowEnd: string;
  /** *Tasks can go here*, for the day planner (docs/product/day-planner.md#free-hours). */
  holdsTasks: boolean;
};

/** A routine's time window, and whether the day planner may put tasks in it. */
export function RoutineTimes(props: {
  value: RoutineTimesState;
  onChange: (change: Partial<RoutineTimesState>) => void;
}) {
  const { value, onChange } = props;
  return (
    <>
      <View className="flex-row items-center justify-between">
        <Text className="text-sm text-ink">At a time</Text>
        <Switch
          accessibilityLabel="At a time"
          value={value.timed}
          onValueChange={(timed) => onChange({ timed })}
        />
      </View>
      {value.timed ? (
        <>
          <View className="flex-row gap-3">
            <View className="flex-1">
              <Field
                label="From (HH:MM)"
                keyboardType="numbers-and-punctuation"
                value={value.windowStart}
                onChangeText={(windowStart) => onChange({ windowStart: windowStart.trim() })}
              />
            </View>
            <View className="flex-1">
              <Field
                label="To (may be next morning)"
                keyboardType="numbers-and-punctuation"
                value={value.windowEnd}
                onChangeText={(windowEnd) => onChange({ windowEnd: windowEnd.trim() })}
              />
            </View>
          </View>
          <View className="flex-row items-center justify-between">
            <View className="flex-1 pr-3">
              <Text className="text-sm text-ink">Tasks can go here</Text>
              <Text className="text-xs text-inkMuted">
                The day planner puts tasks in this time, as in work hours. Off, nothing is planned
                then.
              </Text>
            </View>
            <Switch
              accessibilityLabel="Tasks can go here"
              value={value.holdsTasks}
              onValueChange={(holdsTasks) => onChange({ holdsTasks })}
            />
          </View>
        </>
      ) : null}
    </>
  );
}
