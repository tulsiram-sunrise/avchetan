import {
  type DeviceSplit,
  hourBarTop,
  type ScreenHour,
  screenHoursText,
  screenHourText,
} from '@avchetan/core';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './text';

const HEIGHT = 72;
/** The hours named under the bars. */
const NAMED = [0, 6, 12, 18];

/**
 * A bar for each hour of the day (docs/product/phone-screen-time.md §2): the PCs' time at the
 * bottom, the phone's on top, always in that order, so the two shades are never the only sign.
 * Tapping an hour writes its minutes under the bars; a screen reader gets them all as one text.
 */
export function ScreenTimeHours(props: { hours: ScreenHour[]; devices: DeviceSplit }) {
  const { hours, devices } = props;
  const [picked, setPicked] = useState<number | null>(null);
  const top = hourBarTop(hours);
  const height = (seconds: number) =>
    seconds > 0 ? Math.max(2, Math.round((seconds / top) * HEIGHT)) : 0;
  const shown = picked === null ? undefined : hours[picked];
  const both = devices.pcSec > 0 && devices.phoneSec > 0;
  return (
    <View className="gap-1 pb-1">
      <View accessible accessibilityRole="image" accessibilityLabel={screenHoursText(hours)}>
        <View
          className="flex-row border-b border-line"
          style={{ height: HEIGHT + 2 }}
          // Read as one text above, not as 24 buttons.
          importantForAccessibility="no-hide-descendants"
        >
          {hours.map((hour) => (
            <Pressable
              key={hour.hour}
              accessibilityRole="button"
              accessibilityLabel={screenHourText(hour)}
              className={`flex-1 justify-end px-px ${picked === hour.hour ? 'bg-line' : ''}`}
              onPress={() => setPicked(picked === hour.hour ? null : hour.hour)}
            >
              <View className="rounded-t-sm bg-chart2" style={{ height: height(hour.phoneSec) }} />
              <View
                className={`bg-chart1 ${hour.phoneSec > 0 ? '' : 'rounded-t-sm'}`}
                style={{
                  height: height(hour.pcSec),
                  // The gap that keeps the two shades apart.
                  marginTop: hour.phoneSec > 0 && hour.pcSec > 0 ? 1 : 0,
                }}
              />
            </Pressable>
          ))}
        </View>
        <View className="flex-row" importantForAccessibility="no-hide-descendants">
          {NAMED.map((hour) => (
            <Text key={hour} className="flex-1 text-xs text-inkMuted">
              {String(hour).padStart(2, '0')}
            </Text>
          ))}
        </View>
      </View>
      {both ? (
        <View className="flex-row gap-4" importantForAccessibility="no-hide-descendants">
          <Legend shade="bg-chart1" name="PC" />
          <Legend shade="bg-chart2" name="Phone" />
        </View>
      ) : null}
      {shown ? <Text className="text-sm text-ink">{screenHourText(shown)}</Text> : null}
    </View>
  );
}

function Legend({ shade, name }: { shade: string; name: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={`h-2.5 w-2.5 rounded-sm ${shade}`} />
      <Text className="text-xs text-inkMuted">{name}</Text>
    </View>
  );
}
