import { View } from 'react-native';
import { TOUCH_TARGET, tileColor } from '../theme/shape';
import { usePalette } from '../theme/theme';
import { usePanelStyle } from './panel';
import { Text } from './text';

/**
 * A small made-up Today at the top of More → Appearance (docs/product/new-look.md §6), drawn in
 * the theme, colours and density the app is showing, so a change shows here at once. Everything
 * in it is invented and nothing in it can be tapped.
 */

const NUMBERS = [
  ['Entries', 2],
  ['Activities', 2],
  ['Tasks done', 0],
  ['Still due', 1],
] as const;

const ENTRIES = [
  ['07:40', 'Walked to the park and back, about 40 minutes', 'walking'],
  ['12:15', 'Lunch with the book club', 'friends'],
] as const;

function SampleTile({ label, value, tone }: { label: string; value: number; tone: number }) {
  const style = usePanelStyle(tileColor(usePalette(), tone));
  return (
    <View className="min-w-[45%] flex-1 gap-0.5" style={style}>
      <Text font="numbers" className="text-lg font-semibold text-ink">
        {value}
      </Text>
      <Text className="text-xs text-inkMuted">{label}</Text>
    </View>
  );
}

export function AppearanceSample() {
  const panel = usePanelStyle();
  return (
    <View
      accessible
      accessibilityLabel="A sample day, to see your choices on"
      className="mx-4 mt-4 gap-3"
      style={panel}
    >
      <Text className="text-xs text-inkMuted">A sample day, to see your choices on</Text>
      <Text font="heading" className="text-lg font-semibold text-ink">
        Tuesday, 14 March
      </Text>
      <View className="flex-row flex-wrap gap-2">
        {NUMBERS.map(([label, value], i) => (
          <SampleTile key={label} label={label} value={value} tone={i} />
        ))}
      </View>
      <View className="gap-2">
        {ENTRIES.map(([time, text, tag]) => (
          <View
            key={time}
            className="flex-row items-center gap-3 rounded-lg bg-surfaceSubtle px-3 py-2"
          >
            <Text font="numbers" className="text-xs text-inkMuted">
              {time}
            </Text>
            <Text className="flex-1 text-sm text-ink">{text}</Text>
            <Text className="rounded-full bg-accentSoft px-2 py-0.5 text-xs text-accent">
              {tag}
            </Text>
          </View>
        ))}
      </View>
      <View className="flex-row items-center gap-3" style={{ minHeight: TOUCH_TARGET }}>
        <View className="h-5 w-5 rounded border-2 border-line" />
        <View className="flex-1">
          <Text className="text-sm text-ink">Buy bread on the way home</Text>
          <Text className="text-xs text-warn">due today</Text>
        </View>
        <Text className="rounded-lg bg-accent px-3 py-1.5 text-xs text-onAccent">Done</Text>
      </View>
    </View>
  );
}

/**
 * The sample in one line (an entry with its tag, the accent button, the chart colours), over the
 * top of Appearance once the card has scrolled away, so a colour change still shows.
 */
export function SampleStrip() {
  const [time, text, tag] = ENTRIES[0];
  const panel = usePanelStyle();
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      className="absolute left-0 right-0 top-0 mx-2 mt-1 flex-row items-center gap-2"
      style={[panel, { paddingVertical: 8 }]}
    >
      <Text font="numbers" className="text-xs text-inkMuted">
        {time}
      </Text>
      <Text numberOfLines={1} className="flex-1 text-sm text-ink">
        {text}
      </Text>
      <Text className="rounded-full bg-accentSoft px-2 py-0.5 text-xs text-accent">{tag}</Text>
      <Text className="rounded-lg bg-accent px-3 py-1 text-xs text-onAccent">Done</Text>
      <View className="flex-row items-end gap-0.5">
        <View className="h-4 w-1.5 rounded-sm bg-chart1" />
        <View className="h-3 w-1.5 rounded-sm bg-chart2" />
        <View className="h-2 w-1.5 rounded-sm bg-chart3" />
      </View>
    </View>
  );
}
