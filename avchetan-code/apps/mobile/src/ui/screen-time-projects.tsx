import {
  displayAppName,
  type ScreenCardApp,
  type ScreenProjectTime,
  screenDurationText,
} from '@avchetan/core';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useAction } from '../queries/entries';
import { AppIcon } from './app-icon';
import { Button, Failure } from './parts';
import { SetGoal } from './screen-goals';
import { AssignApp } from './screen-time-assign';
import { Text } from './text';

/** A project on the Screen time card; opened, its apps: the PCs' first, then the phone's. */
export function ProjectRow(props: {
  project: ScreenProjectTime;
  name: string;
  share: number;
  today: string;
}) {
  const { project, name } = props;
  const [open, setOpen] = useState(false);
  return (
    <View className="gap-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${name}, ${screenDurationText(project.activeSec)}`}
        accessibilityHint="Shows its apps"
        className="flex-row items-center gap-3 py-1"
        onPress={() => setOpen(!open)}
      >
        <Text className="w-28 text-sm text-ink" numberOfLines={1}>
          {name}
        </Text>
        <View className="h-2 flex-1 rounded bg-line">
          <View
            className="h-2 rounded bg-accent"
            style={{ width: `${Math.round(props.share * 100)}%` }}
          />
        </View>
        <Text className="w-20 text-right text-sm text-ink">
          {screenDurationText(project.activeSec)}
        </Text>
      </Pressable>
      {open
        ? project.apps.map((app, index) => (
            <View key={app.app.toLowerCase()} className="gap-1">
              {app.onPhone && !project.apps[index - 1]?.onPhone ? (
                <Text className="ml-4 pt-1 text-xs font-semibold text-inkMuted">Phone</Text>
              ) : null}
              <AppRow app={app} unassigned={project.projectId === null} today={props.today} />
            </View>
          ))
        : null}
      {open && project.projectId ? (
        <View className="ml-4 pt-1">
          <SetGoal
            about={{ subject: 'project', projectId: project.projectId }}
            name={name}
            today={props.today}
          />
        </View>
      ) : null}
    </View>
  );
}

type AppStep = 'idle' | 'menu' | 'ignoring' | 'assigning';

function AppRow(props: { app: ScreenCardApp; unassigned: boolean; today: string }) {
  const { app } = props;
  const name = displayAppName(app.app, app.appName);
  const [step, setStep] = useState<AppStep>('idle');
  const ignore = useAction('screen.ignoreApp');
  return (
    <View className="ml-4 gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${screenDurationText(app.activeSec)}`}
        accessibilityHint="Shows what you can do with this app"
        className="flex-row items-center gap-2 py-1"
        onPress={() => setStep(step === 'idle' ? 'menu' : 'idle')}
      >
        <AppIcon app={app.app} name={name} />
        <Text className="flex-1 text-sm text-ink" numberOfLines={1}>
          {name}
        </Text>
        <Text className="text-sm text-inkMuted">{screenDurationText(app.activeSec)}</Text>
      </Pressable>
      {app.names.length > 0 ? (
        // Folders, solutions and design files from the title (ADR-0039).
        <Text className="ml-2 text-xs text-inkMuted" numberOfLines={2}>
          {app.names
            .slice(0, 5)
            .map(({ name: each, activeSec }) => `${each} ${screenDurationText(activeSec)}`)
            .join(' · ')}
          {app.names.length > 5 ? ' · …' : ''}
        </Text>
      ) : null}
      {step === 'menu' ? (
        <View className="gap-2">
          <View className="flex-row flex-wrap gap-2">
            {props.unassigned ? (
              <Button
                label="Assign to project"
                accessibilityLabel={`Assign ${name} to a project`}
                onPress={() => setStep('assigning')}
              />
            ) : null}
            <Button
              label="Ignore app"
              accessibilityLabel={`Ignore ${name}`}
              onPress={() => setStep('ignoring')}
            />
          </View>
          <SetGoal
            about={{ subject: 'app', app: app.app, appName: app.appName }}
            name={name}
            today={props.today}
          />
        </View>
      ) : null}
      {step === 'ignoring' ? (
        <View className="gap-2">
          <Text className="text-sm text-ink">
            Ignore {name}? Avchetan stops counting it, and its past screen time and goals are
            deleted on all your devices. You can take it off the list in More → Screen time
            settings.
          </Text>
          <View className="flex-row gap-2">
            <Button
              danger="solid"
              label={ignore.isPending ? 'Ignoring…' : 'Ignore and delete'}
              disabled={ignore.isPending}
              onPress={() =>
                ignore.mutate(
                  { app: app.app, appName: app.appName },
                  { onSuccess: () => setStep('idle') },
                )
              }
            />
            <Button label="Cancel" onPress={() => setStep('idle')} />
          </View>
          <Failure error={ignore.error} />
        </View>
      ) : null}
      {step === 'assigning' ? (
        <AssignApp
          app={app}
          names={app.names.map(({ name: each }) => each)}
          today={props.today}
          onDone={() => setStep('idle')}
        />
      ) : null}
    </View>
  );
}
