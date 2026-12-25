import type { Task } from '@avchetan/db/sqlite';
import { View } from 'react-native';
import { tileColor } from '../theme/shape';
import { usePalette, useTheme } from '../theme/theme';
import { usePanelStyle } from './panel';
import { Text } from './text';

/**
 * The day in four numbers above the brief, for the themes that show one (Focus, Bento;
 * docs/product/new-look.md §1), as on the PC. The same numbers are in the brief's line in
 * every theme.
 */
export function SummaryRow(props: {
  entries: number;
  activities: readonly unknown[] | undefined;
  tasks: { due: readonly Task[]; done: readonly Task[] } | undefined;
}) {
  if (!useTheme().pages.summaryRow) return null;
  const due = props.tasks?.due ?? [];
  const numbers = [
    ['Entries', props.entries],
    ['Activities', props.activities?.length ?? 0],
    ['Tasks done', (props.tasks?.done.length ?? 0) + due.filter((t) => t.completedAt).length],
    ['Still due', due.filter((t) => !t.completedAt).length],
  ] as const;
  return (
    <View accessibilityLabel="The day in numbers" className="flex-row flex-wrap gap-2 py-1">
      {numbers.map(([label, value], i) => (
        <SummaryTile key={label} label={label} value={value} tone={i} />
      ))}
    </View>
  );
}

function SummaryTile(props: { label: string; value: number; tone: number }) {
  const palette = usePalette();
  // A theme without tiles gets its own panel colour here.
  const style = usePanelStyle(tileColor(palette, props.tone));
  return (
    <View
      accessible
      accessibilityLabel={`${props.label}: ${props.value}`}
      className="min-w-[45%] flex-1 gap-0.5"
      style={style}
    >
      <Text font="numbers" className="text-2xl font-semibold text-ink">
        {props.value}
      </Text>
      <Text className="text-xs text-inkMuted">{props.label}</Text>
    </View>
  );
}
