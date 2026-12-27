import {
  focusTimesText,
  ON_SCREEN_HEADING,
  screenDurationText,
  type UnloggedProject,
  unloggedText,
} from '@avchetan/core';
import { View } from 'react-native';
import { useUnloggedTime } from '../queries/brief';
import { useAction } from '../queries/entries';
import { appTimeZone } from '../services/time-zone';
import { Button, Failure } from './parts';
import { Text } from './text';

/**
 * **On screen** in the brief: the line saved with it, then, live from this phone's own data, the
 * projects with time that was never logged (docs/product/screen-time-goals.md §2).
 */
export function OnScreen(props: { day: string; text: string | null }) {
  const unlogged = useUnloggedTime(props.day).data ?? [];
  if (!props.text && unlogged.length === 0) return null;
  return (
    <>
      <Text accessibilityRole="header" className="text-xs font-semibold text-inkMuted">
        {ON_SCREEN_HEADING}
      </Text>
      {props.text ? <Text className="text-sm text-ink">{props.text}</Text> : null}
      {unlogged.map((project) => (
        <Unlogged key={project.projectId} project={project} />
      ))}
    </>
  );
}

function Unlogged({ project }: { project: UnloggedProject }) {
  const log = useAction('screen.logFocusBlock');
  const zone = appTimeZone();
  return (
    <View className="gap-1">
      <Text className="text-sm text-ink">{unloggedText(project)}</Text>
      {project.blocks.map((block) => {
        const times = focusTimesText(block, zone);
        return (
          <View key={block.id} className="flex-row items-center gap-3 pl-4">
            <Text className="flex-1 text-sm text-ink">
              {times} <Text className="text-inkMuted">{screenDurationText(block.activeSec)}</Text>
            </Text>
            <Button
              label="Log"
              accessibilityLabel={`Log ${project.name}, ${times}, as an activity`}
              disabled={log.isPending}
              onPress={() => log.mutate({ id: block.id, timeZone: zone })}
            />
          </View>
        );
      })}
      <Failure error={log.error} />
    </View>
  );
}
