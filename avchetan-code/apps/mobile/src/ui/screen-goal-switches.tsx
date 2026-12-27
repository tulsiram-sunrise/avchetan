import {
  GOAL_SWITCHES,
  type GoalSwitch,
  goalFields,
  type ScreenGoalProgress,
} from '@avchetan/core';
import { Switch, View } from 'react-native';
import { useAction } from '../queries/entries';
import { useAskForGoalNotices, useGoalNoticesAllowed } from '../queries/goal-notices';
import { Button, Failure } from './parts';
import { Text } from './text';

/**
 * Where one goal shows: the card, the widget and a notification. Turning the notification on asks
 * Android to allow them; refused, it stays off.
 */
export function GoalSwitches({ progress }: { progress: ScreenGoalProgress }) {
  const { goal, name } = progress;
  const save = useAction('screen.saveGoal');
  const ask = useAskForGoalNotices();
  const busy = save.isPending || ask.isPending;

  const set = async (field: GoalSwitch, on: boolean) => {
    if (field === 'notify' && on && !(await ask.mutateAsync().catch(() => false))) return;
    save.mutate({ goal: { ...goalFields(progress), [field]: on } });
  };

  return (
    <View>
      {GOAL_SWITCHES.map(({ field, label, about }) => (
        <View key={field} className="flex-row items-center justify-between">
          <Text className="text-sm text-ink">{label}</Text>
          <Switch
            accessibilityLabel={about(name)}
            value={goal[field]}
            disabled={busy}
            onValueChange={(on) => void set(field, on)}
          />
        </View>
      ))}
      {ask.data === false && !goal.notify ? <NotAllowed /> : null}
      <Failure error={save.error ?? ask.error} />
    </View>
  );
}

const NotAllowed = () => (
  <Text className="text-sm text-danger">
    Android didn't allow notifications. Turn them on for Avchetan in Android's settings (Apps →
    Avchetan → Notifications), then try again.
  </Text>
);

/** A goal's switch is on, perhaps turned on on the PC, but this phone may not notify. */
export function GoalNoticesOff({ goals }: { goals: readonly ScreenGoalProgress[] }) {
  const allowed = useGoalNoticesAllowed();
  const ask = useAskForGoalNotices();
  if (allowed.data !== false || !goals.some(({ goal }) => goal.notify)) return null;
  return (
    <View className="gap-2">
      <Text className="text-sm text-inkMuted">
        Android doesn't allow this phone's notifications for your goals yet.
      </Text>
      <View className="flex-row">
        <Button label="Allow notifications" disabled={ask.isPending} onPress={() => ask.mutate()} />
      </View>
      {ask.data === false ? <NotAllowed /> : null}
      <Failure error={ask.error} />
    </View>
  );
}
