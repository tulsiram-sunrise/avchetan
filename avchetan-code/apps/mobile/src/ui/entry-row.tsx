import { clipboardOf, windowContextOf } from '@avchetan/core';
import type { Activity, RawLog, Task } from '@avchetan/db/sqlite';
import {
  describeError,
  formatDueDate,
  formatTime,
  parseLastError,
  type Theme,
} from '@avchetan/shared';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import { TOUCH_TARGET, tileColor } from '../theme/shape';
import { usePalette } from '../theme/theme';
import { usePanelStyle } from './panel';
import { privatePrefix, WaitsForLocalAi } from './private-mark';
import { retryNote, willRetry } from './retry-note';
import { StatusBadge } from './status-badge';
import { TaskCheck } from './task-row';
import { Text } from './text';
import { useUndo } from './undo-bar';

/** How Today draws its entries in the theme shown (docs/product/new-look.md §1). */
export type EntryLook = Theme['pages']['today'];

type EntryProps = {
  rawLog: RawLog;
  activities: Activity[];
  tasks: Task[];
  addedOn?: string | null;
  /** Opened from Search: drawn with an accent border for a moment. */
  outlined?: boolean;
  /** Called with the row's top within the list, so the list can scroll to it. */
  onLayoutY?: ((y: number) => void) | undefined;
  /** Tags on the entry or its activities; tapping one opens its page. */
  tagPaths?: readonly string[];
  /** A list row (the default), a card, a point on a timeline or a coloured tile. */
  look?: EntryLook;
  /** Its place in the day, for the tile's colour. */
  index?: number;
};

/**
 * One entry with what was extracted from it. Tap for details. `addedOn` is set when it shows
 * on a day other than the one it was typed (docs/product/days-view.md). Only the frame changes
 * with the look; what it shows and does is the same.
 */
export function EntryRow(props: EntryProps) {
  const { rawLog, onLayoutY } = props;
  const look = props.look ?? 'list';
  const palette = usePalette();
  const panel = usePanelStyle(look === 'tiles' ? tileColor(palette, props.index ?? 0) : undefined);
  const outline: ViewStyle | undefined = props.outlined
    ? { borderColor: palette.accent, borderWidth: 2 }
    : undefined;
  const time = formatTime(rawLog.capturedAt);
  const frame = FRAMES[look];
  // Deleted, and waiting for Undo.
  if (useUndo().isHidden(rawLog.id)) return null;
  return (
    <Pressable
      accessibilityRole="button"
      className={frame.className}
      style={[
        { minHeight: TOUCH_TARGET },
        look === 'cards' || look === 'tiles' ? panel : undefined,
        outline,
      ]}
      onLayout={onLayoutY ? (event) => onLayoutY(event.nativeEvent.layout.y) : undefined}
      onPress={() => router.push(`/log/${rawLog.id}`)}
    >
      {look === 'timeline' ? (
        <TimelinePoint time={time}>
          <EntryBody {...props} time={null} />
        </TimelinePoint>
      ) : (
        <EntryBody {...props} time={time} />
      )}
    </Pressable>
  );
}

const FRAMES: Record<EntryLook, { className: string }> = {
  list: { className: 'gap-1.5 border-b border-line bg-surfaceRaised px-4 py-3' },
  cards: { className: 'mx-4 mb-3 gap-1.5' },
  timeline: { className: 'flex-row px-4' },
  tiles: { className: 'mx-4 mb-3 gap-1.5' },
};

/** The time on the left, the day's line with this entry's dot, then the entry. */
function TimelinePoint(props: { time: string; children: ReactNode }) {
  return (
    <>
      <Text font="numbers" className="w-14 pt-3 text-xs text-inkMuted">
        {props.time}
      </Text>
      <View className="w-4 items-center">
        <View className="absolute bottom-0 top-0 w-0.5 bg-line" />
        <View className="mt-4 h-2.5 w-2.5 rounded-full bg-accent" />
      </View>
      <View className="flex-1 gap-1.5 py-3 pl-2">{props.children}</View>
    </>
  );
}

function EntryBody(props: EntryProps & { time: string | null }) {
  const { rawLog, activities, tasks } = props;
  const window = windowContextOf(rawLog.context);
  const copied = clipboardOf(rawLog.context);
  const when = [props.time, props.addedOn ? `added on ${props.addedOn}` : null]
    .filter(Boolean)
    .join(' · ');
  return (
    <>
      <View className="flex-row items-center justify-between">
        <Text font="numbers" className="text-xs text-inkMuted">
          {when}
        </Text>
        <StatusBadge status={rawLog.status} />
      </View>
      <Text className="text-sm text-ink">
        {privatePrefix(rawLog)}
        {rawLog.content}
      </Text>
      <TagChips paths={props.tagPaths ?? []} />
      <WaitsForLocalAi rawLog={rawLog} />
      {window || copied ? (
        <Text className="text-xs text-inkMuted">
          {[window ? `from ${window.app_name}` : null, copied ? 'with clipboard' : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      ) : null}
      {willRetry(rawLog) ? (
        <Text className="text-xs text-inkMuted">{retryNote(rawLog)}</Text>
      ) : rawLog.lastError ? (
        <Text numberOfLines={2} className="text-xs text-danger">
          {describeError(parseLastError(rawLog.lastError)).message}
        </Text>
      ) : null}
      {activities.map((activity) => (
        <Text key={activity.id} className="text-xs text-inkMuted">
          {activity.title}
        </Text>
      ))}
      {tasks.map((task) => (
        <View key={task.id} className="flex-row items-center gap-2">
          <TaskCheck task={task} />
          <Text
            className={`flex-1 text-xs ${task.completedAt ? 'text-inkMuted line-through' : 'text-ink'}`}
          >
            {task.title}
            {task.dueDate ? ` · due ${formatDueDate(task.dueDate)}` : ''}
          </Text>
        </View>
      ))}
    </>
  );
}

/** Tag chips; each opens its tag's page. */
export function TagChips(props: { paths: readonly string[] }) {
  if (props.paths.length === 0) return null;
  return (
    <View className="flex-row flex-wrap gap-1.5">
      {props.paths.map((path) => (
        <Pressable
          key={path}
          accessibilityRole="link"
          accessibilityLabel={`Open tag ${path}`}
          hitSlop={4}
          className="rounded-full bg-surface px-2 py-0.5"
          onPress={() => router.push({ pathname: '/tag', params: { path } })}
        >
          <Text className="text-xs text-inkMuted">#{path}</Text>
        </Pressable>
      ))}
    </View>
  );
}
