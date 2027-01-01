import { planBreakChoices, planBreakLabel } from '@avchetan/core';
import { View } from 'react-native';
import { usePlanBreak } from '../queries/day-plan';
import { useAction } from '../queries/entries';
import { Chip, Failure } from './parts';
import { Text } from './text';

/** The pause after an item of an hour or more (docs/product/day-planner.md#placing); synced. */
export function PlanBreakSetting() {
  const current = usePlanBreak();
  const set = useAction('plan.setBreak');
  return (
    <View className="gap-3 px-4">
      <Text className="text-sm text-inkMuted">
        The day planner leaves this much after anything of an hour or more. On all your devices.
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {current.isSuccess
          ? planBreakChoices(current.data).map((minutes) => (
              <Chip
                key={minutes}
                menu={false}
                label={planBreakLabel(minutes)}
                active={minutes === current.data}
                onPress={() => set.mutate({ minutes })}
              />
            ))
          : null}
      </View>
      <Failure error={current.error ?? set.error} />
    </View>
  );
}
