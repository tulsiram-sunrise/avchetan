import { planBriefText } from '@avchetan/core';
import { type PlanOnDay, planItemDone } from '@avchetan/db/sqlite';
import { Switch, View } from 'react-native';
import { useDayPlan } from '../queries/day-plan';
import { useAction } from '../queries/entries';
import { useChooseRing, useRing } from '../queries/reminders';
import { Failure } from './parts';
import { Text } from './text';

/**
 * *Notify me at each start*, for one plan (docs/product/day-planner.md#2-during-the-day). The
 * choice syncs; whether this phone rings is its own setting. Turned on here on a phone that is
 * set to ring, it asks Android for notifications when they aren't allowed yet.
 */
export function PlanNotify(props: { plan: PlanOnDay; day: string; today: string }) {
  const { plan, day } = props;
  const change = useAction('plan.setNotify');
  const ring = useRing();
  const allow = useChooseRing();
  if (day < props.today || plan.items.every(planItemDone)) return null;
  const on = change.isPending ? change.variables.notify : plan.plan.notify;
  const quiet = ring.isSuccess && !(ring.data.ring && ring.data.allowed);
  return (
    <View className="gap-1 px-4 pt-2">
      <View className="flex-row items-center justify-between">
        <Text className="flex-1 text-base text-ink">Notify me at each start</Text>
        <Switch
          accessibilityLabel="Notify me at each start"
          value={on}
          disabled={change.isPending}
          onValueChange={(notify) => {
            change.mutate({ planDate: day, notify });
            if (notify && ring.data?.ring && !ring.data.allowed) allow.mutate(true);
          }}
        />
      </View>
      {on && quiet && !allow.isPending ? (
        <Text className="text-sm text-inkMuted">
          This phone stays quiet. To be told here, turn on Ring for reminders on this device under
          More → Reminders.
        </Text>
      ) : null}
      <Failure error={change.error ?? allow.error} />
    </View>
  );
}

/** The brief's line about the day's plan, counted as it is now. */
export function PlanLine({ day }: { day: string }) {
  const text = planBriefText(useDayPlan(day).data?.plan);
  return text ? <Text className="text-sm text-ink">{text}</Text> : null;
}
