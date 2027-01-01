import {
  type DayScreenTime,
  deviceSplitText,
  displayAppName,
  focusTimesText,
  HOURS_KEPT_TEXT,
  type ScreenFocusBlock,
  screenDurationText,
} from '@avchetan/core';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useProjectList } from '../queries/collections';
import { useDayScreenTime } from '../queries/days';
import { useAction } from '../queries/entries';
import { usePhoneGapText } from '../queries/screen-time';
import { appTimeZone } from '../services/time-zone';
import { usePalette } from '../theme/theme';
import { AppIcon } from './app-icon';
import { Button, Failure } from './parts';
import { GoalLines } from './screen-goals';
import { RuleSuggestion } from './screen-time-assign';
import { ScreenTimeHours } from './screen-time-hours';
import { ProjectRow } from './screen-time-projects';
import { Text } from './text';

/**
 * The day's screen time from the PCs and this phone (docs/product/screen-time.md#4-the-screen-
 * time-card, phone-screen-time.md §2): the same card as on the PC, collapsed. No card on a day
 * without screen time, but a day the phone has a hole in says so.
 */
export function ScreenTimeCard(props: { day: string; today: string; defaultOpen?: boolean }) {
  const { day, today } = props;
  const palette = usePalette();
  const screen = useDayScreenTime(day);
  const [open, setOpen] = useState(props.defaultOpen ?? false);
  const gap = usePhoneGapText(day);
  const data = screen.data;
  if (!data) return null;
  if (data.totalSec === 0 && data.focusBlocks.length === 0) {
    return gap ? <Text className="px-4 pt-4 text-sm text-inkMuted">{gap}</Text> : null;
  }
  const split = deviceSplitText(data.devices);
  return (
    <View>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        className="flex-row items-center justify-between px-4 pb-1 pt-4"
        onPress={() => setOpen(!open)}
      >
        <Text className="text-xs font-semibold uppercase tracking-wide text-inkMuted">
          Screen time · {screenDurationText(data.totalSec)}
        </Text>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={palette.inkMuted} />
      </Pressable>
      {split ? <Text className="px-4 pb-1 text-sm text-inkMuted">{split}</Text> : null}
      {gap ? <Text className="px-4 pb-1 text-sm text-inkMuted">{gap}</Text> : null}
      {day === today ? <GoalLines today={today} /> : null}
      {day === today ? <RuleSuggestion today={today} /> : null}
      {open ? <Details day={day} today={today} data={data} /> : null}
    </View>
  );
}

function Details(props: { day: string; today: string; data: DayScreenTime }) {
  const { data } = props;
  const projects = useProjectList();
  const projectName = (id: string | null) =>
    id === null
      ? 'No project'
      : (projects.data?.find((project) => project.id === id)?.name ?? 'Archived project');
  const largest = Math.max(1, ...data.projects.map((project) => project.activeSec));
  return (
    <View className="gap-2 px-4">
      {data.hoursFolded ? (
        <Text className="text-sm text-inkMuted">{HOURS_KEPT_TEXT}</Text>
      ) : (
        <ScreenTimeHours hours={data.hours} devices={data.devices} />
      )}
      {data.projects.map((project) => (
        <ProjectRow
          key={project.projectId ?? 'none'}
          project={project}
          name={projectName(project.projectId)}
          share={project.activeSec / largest}
          today={props.today}
        />
      ))}
      {data.focusBlocks.map((block) => (
        <FocusRow
          key={block.id}
          block={block}
          subject={
            block.projectId
              ? projectName(block.projectId)
              : block.app
                ? displayAppName(block.app, block.app)
                : 'Focused work'
          }
        />
      ))}
      {data.lateSec >= 60 ? (
        <Text className="text-sm text-inkMuted">
          Late: {screenDurationText(data.lateSec)} after 23:00
        </Text>
      ) : null}
      <DeleteDay day={props.day} />
    </View>
  );
}

function FocusRow(props: { block: ScreenFocusBlock; subject: string }) {
  const { block, subject } = props;
  const logAction = useAction('screen.logFocusBlock');
  const zone = appTimeZone();
  const times = focusTimesText(block, zone);
  return (
    <View className="gap-1">
      <View className="flex-row items-center gap-2">
        {block.app && !block.projectId ? (
          <AppIcon app={block.app} name={displayAppName(block.app, block.app)} />
        ) : null}
        <Text className="flex-1 text-sm text-ink">
          Focus: {times} {subject} {screenDurationText(block.activeSec)}
        </Text>
        {block.logged ? (
          <Text className="text-sm text-inkMuted">Logged ✓</Text>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Log focus ${times} as an activity`}
            disabled={logAction.isPending}
            hitSlop={8}
            onPress={() => logAction.mutate({ id: block.id, timeZone: zone })}
          >
            <Text className="text-sm text-accent">Log as activity</Text>
          </Pressable>
        )}
      </View>
      <Failure error={logAction.error} />
    </View>
  );
}

function DeleteDay({ day }: { day: string }) {
  const [confirming, setConfirming] = useState(false);
  const remove = useAction('screen.deleteDay');
  if (!confirming) {
    return (
      <View className="flex-row">
        <Button
          danger="plain"
          label="Delete this day’s screen time"
          onPress={() => setConfirming(true)}
        />
      </View>
    );
  }
  return (
    <View className="gap-2">
      <Text className="text-sm text-ink">
        Delete this day’s screen time on all your devices? Activities you logged from focus blocks
        stay.
      </Text>
      <View className="flex-row gap-2">
        <Button
          danger="solid"
          label={remove.isPending ? 'Deleting…' : 'Delete'}
          disabled={remove.isPending}
          onPress={() => remove.mutate({ day }, { onSuccess: () => setConfirming(false) })}
        />
        <Button label="Cancel" onPress={() => setConfirming(false)} />
      </View>
      <Failure error={remove.error} />
    </View>
  );
}
