import {
  type DayScreenTime,
  displayAppName,
  focusTimesText,
  localHourOf,
  ruleSuggestionText,
  type ScreenAppTime,
  type ScreenFocusBlock,
  type ScreenProjectTime,
  screenDurationText,
} from '@avchetan/core';

import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useProjectList } from '../queries/collections';
import { useDayScreenTime, useRuleSuggestions, useUnassignedScreenTime } from '../queries/days';
import { useAction } from '../queries/entries';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';
import { usePalette } from '../theme/theme';
import { Button, Failure } from './parts';
import { PickSheet } from './pick-sheet';

/**
 * The PC's screen time on this day, synced (docs/product/screen-time.md#4-the-screen-time-card):
 * the same card as on the PC, collapsed. No card on a day without screen time; the phone records
 * none itself until v0.8.x, so it never offers to turn it on.
 */
export function ScreenTimeCard({ day, today }: { day: string; today: string }) {
  const palette = usePalette();
  const screen = useDayScreenTime(day);
  const [open, setOpen] = useState(false);
  const data = screen.data;
  if (!data || (data.totalSec === 0 && data.focusBlocks.length === 0)) return null;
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
      {day === today ? <RuleSuggestion today={today} /> : null}
      {open ? <Details day={day} today={today} data={data} /> : null}
    </View>
  );
}

/**
 * The first rule suggestion (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions):
 * an app with more than 2 hours and no project in the last 7 days. **Not this app** hides it on
 * this phone; the PC keeps its own list.
 */
function RuleSuggestion({ today }: { today: string }) {
  const suggestions = useRuleSuggestions(today);
  const hide = useAction('screen.hideSuggestion');
  // Kept here: the new rule takes the app off the list before the 7-day offer.
  const [linking, setLinking] = useState<ScreenAppTime | null>(null);
  if (linking) {
    return (
      <View className="px-4 pb-2">
        <AssignApp app={linking} today={today} onDone={() => setLinking(null)} />
      </View>
    );
  }
  const app = suggestions.data?.[0];
  if (!app) return null;
  return (
    <View className="gap-2 px-4 pb-2">
      <Text className="text-sm text-ink">{ruleSuggestionText(app)}</Text>
      <View className="flex-row flex-wrap gap-2">
        <Button
          label="Link"
          accessibilityLabel={`Link ${displayAppName(app.app, app.appName)} to a project`}
          onPress={() => setLinking(app)}
        />
        <Button
          label="Not this app"
          accessibilityLabel={`Don't suggest ${displayAppName(app.app, app.appName)} again`}
          disabled={hide.isPending}
          onPress={() => hide.mutate({ app: app.app })}
        />
      </View>
      <Failure error={hide.error} />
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

function ProjectRow(props: {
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
        ? project.apps.map((app) => (
            <AppRow
              key={app.app.toLowerCase()}
              app={app}
              unassigned={project.projectId === null}
              today={props.today}
            />
          ))
        : null}
    </View>
  );
}

type AppStep = 'idle' | 'menu' | 'ignoring' | 'assigning';

function AppRow(props: { app: ScreenAppTime; unassigned: boolean; today: string }) {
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
        <Text className="flex-1 text-sm text-ink" numberOfLines={1}>
          {name}
        </Text>
        <Text className="text-sm text-inkMuted">{screenDurationText(app.activeSec)}</Text>
      </Pressable>
      {step === 'menu' ? (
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
      ) : null}
      {step === 'ignoring' ? (
        <View className="gap-2">
          <Text className="text-sm text-ink">
            Ignore {name}? Avchetan stops counting it, and its past screen time is deleted on all
            your devices. You can take it off the list in the PC’s Settings → Screen time.
          </Text>
          <View className="flex-row gap-2">
            <Button
              primary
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
        <AssignApp app={app} today={props.today} onDone={() => setStep('idle')} />
      ) : null}
    </View>
  );
}

/** **Assign to project**: a rule from now on, then the offer for the last 7 days. */
function AssignApp(props: { app: ScreenAppTime; today: string; onDone: () => void }) {
  const { app, today } = props;
  const name = displayAppName(app.app, app.appName);
  const { store } = useServices();
  const projects = useProjectList();
  const assign = useAction('screen.assignApp');
  const move = useAction('screen.moveRecent');
  const [picking, setPicking] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [currentHour] = useState(
    () => localHourOf(Date.parse(store.clock.now()), appTimeZone()).hour,
  );
  const assigned = projectId !== null && assign.isSuccess;
  const unassigned = useUnassignedScreenTime(assigned ? app.app : null, today, currentHour);
  const project = projects.data?.find((row) => row.id === projectId);
  const choices = projects.data ?? [];

  if (!assigned) {
    if (choices.length === 0) {
      return (
        <View className="gap-2">
          <Text className="text-sm text-inkMuted">
            No projects yet. Make one under Projects, then come back.
          </Text>
          <Button label="OK" onPress={props.onDone} />
        </View>
      );
    }
    return (
      <View className="gap-2">
        <PickSheet
          open={
            picking
              ? {
                  title: `Give ${name} to`,
                  options: choices.map((row) => ({ value: row.id, label: row.name })),
                  selected: projectId ?? '',
                }
              : undefined
          }
          onPick={(id) => {
            setPicking(false);
            setProjectId(id);
            assign.mutate({ app: app.app, projectId: id });
          }}
          onClose={() => {
            setPicking(false);
            if (!assign.isPending) props.onDone();
          }}
        />
        {assign.isPending ? <Text className="text-sm text-inkMuted">Assigning…</Text> : null}
        <Failure error={assign.error} />
        {assign.error ? <Button label="Close" onPress={props.onDone} /> : null}
      </View>
    );
  }

  const seconds = unassigned.data ?? 0;
  if (!unassigned.isSuccess) return <Failure error={unassigned.error} />;
  if (seconds < 60) {
    return (
      <View className="gap-2">
        <Text className="text-sm text-ink">
          From now on, {name} counts for {project?.name ?? 'the project'}.
        </Text>
        <Button label="OK" onPress={props.onDone} />
      </View>
    );
  }
  return (
    <View className="gap-2">
      <Text className="text-sm text-ink">
        Also give the last 7 days of {name} ({screenDurationText(seconds)}) to{' '}
        {project?.name ?? 'the project'}? Only time with no project moves.
      </Text>
      <View className="flex-row gap-2">
        <Button
          primary
          label={move.isPending ? 'Moving…' : 'Yes'}
          disabled={move.isPending}
          onPress={() =>
            move.mutate(
              { app: app.app, projectId: projectId ?? '', today, currentHour },
              { onSuccess: props.onDone },
            )
          }
        />
        <Button label="No, from now on" disabled={move.isPending} onPress={props.onDone} />
      </View>
      <Failure error={move.error} />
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
        <Button label="Delete this day’s screen time" onPress={() => setConfirming(true)} />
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
          primary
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
