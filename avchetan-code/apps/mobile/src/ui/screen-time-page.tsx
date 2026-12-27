import { addDays, formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useDayScreenTime, useToday } from '../queries/days';
import { usePhoneScreenTime } from '../queries/screen-time';
import { Button } from './parts';
import { ScreenTimeCard } from './screen-time-card';
import { UsageAccessOff } from './screen-time-offer';
import { Text } from './text';

/**
 * Insights → Screen time (docs/product/new-look.md §2): a day's Screen time card, open, with a
 * way back through earlier days, as on the PC. The same card stays on Today.
 */
export function ScreenTimePage() {
  const today = useToday();
  const [day, setDay] = useState(today);
  const screen = useDayScreenTime(day).data;
  const empty = screen ? screen.totalSec === 0 && screen.focusBlocks.length === 0 : false;
  const phone = usePhoneScreenTime().data;
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="pb-24">
      <View className="flex-row flex-wrap items-center gap-2 px-4 pt-4">
        <Button
          label="←"
          accessibilityLabel="Previous day"
          onPress={() => setDay(addDays(day, -1))}
        />
        <Text className="flex-1 text-center text-base text-ink">
          {formatLocalDate(day, { weekday: 'short', day: 'numeric', month: 'short' })}
        </Text>
        <Button
          label="→"
          accessibilityLabel="Next day"
          disabled={day >= today}
          onPress={() => setDay(addDays(day, 1))}
        />
        {day !== today ? <Button label="Today" onPress={() => setDay(today)} /> : null}
      </View>
      {phone?.enabled && !phone.access ? (
        <View className="px-4 pt-4">
          <UsageAccessOff />
        </View>
      ) : null}
      {empty ? (
        <Text className="px-4 pt-4 text-sm text-inkMuted">
          {day === today ? 'Nothing recorded yet today.' : 'Nothing was recorded on this day.'}
        </Text>
      ) : null}
      <ScreenTimeCard key={day} day={day} today={today} defaultOpen />
    </ScrollView>
  );
}
