import {
  GOAL_DEVICE_LABELS,
  GOAL_DIRECTION_LABELS,
  goalMinutes,
  type ScreenGoalAbout,
  type ScreenGoalProgress,
} from '@avchetan/core';
import { SCREEN_GOAL_DEVICES, SCREEN_GOAL_DIRECTIONS } from '@avchetan/db';
import { useState } from 'react';
import { View } from 'react-native';
import { useProjectList } from '../queries/collections';
import { useGoalApps, useToday } from '../queries/days';
import { useAction } from '../queries/entries';
import { AppIcon } from './app-icon';
import { AskFirst, Button, Chip, Failure, Field } from './parts';
import { type PickOption, PickSheet } from './pick-sheet';
import { Text } from './text';

const NEW_GOAL_MIN = 60;

/**
 * **Set a goal** and **Change goal** (docs/product/screen-time-goals.md §1). `about` is fixed on
 * the card and when changing a goal; in Settings a new goal first asks for it.
 */
export function GoalForm(props: {
  about?: { goal: ScreenGoalAbout; name: string };
  current?: ScreenGoalProgress | undefined;
  onDone: () => void;
}) {
  const { current } = props;
  const save = useAction('screen.saveGoal');
  const remove = useAction('screen.removeGoal');
  const [picked, setPicked] = useState<ScreenGoalAbout | null>(null);
  const [direction, setDirection] = useState(current?.direction ?? 'at_most');
  const start = current?.goal.minutes ?? NEW_GOAL_MIN;
  const [hours, setHours] = useState(String(Math.floor(start / 60)));
  const [minutes, setMinutes] = useState(String(start % 60));
  const about = props.about?.goal ?? picked;
  const total = goalMinutes(hours, minutes);
  const pending = save.isPending || remove.isPending;
  const done = { onSuccess: props.onDone };

  return (
    <View className="gap-3 rounded-lg border border-line p-3">
      <Text accessibilityRole="header" className="text-sm font-medium text-ink">
        {props.about ? `Goal for ${props.about.name}, each day` : 'New goal, each day'}
      </Text>
      {props.about ? null : <GoalAboutPicker about={picked} onPick={setPicked} />}
      <View className="flex-row gap-2">
        {SCREEN_GOAL_DIRECTIONS.map((each) => (
          <Chip
            key={each}
            label={GOAL_DIRECTION_LABELS[each]}
            active={direction === each}
            menu={false}
            onPress={() => setDirection(each)}
          />
        ))}
      </View>
      <View className="flex-row gap-3">
        <View className="flex-1">
          <Field label="Hours" keyboardType="number-pad" value={hours} onChangeText={setHours} />
        </View>
        <View className="flex-1">
          <Field
            label="Minutes"
            keyboardType="number-pad"
            value={minutes}
            onChangeText={setMinutes}
          />
        </View>
      </View>
      {total === null ? (
        <Text className="text-sm text-danger">Whole numbers, from 1 minute to 24 hours a day.</Text>
      ) : null}
      <View className="flex-row flex-wrap gap-2">
        <Button
          primary
          label={save.isPending ? 'Saving…' : 'Save goal'}
          disabled={pending || about === null || total === null}
          onPress={() => {
            if (about === null || total === null) return;
            save.mutate(
              {
                goal: { ...about, direction, minutes: total },
                ...(current ? { replaces: current.goal.id } : {}),
              },
              done,
            );
          }}
        />
        <Button label="Cancel" disabled={pending} onPress={props.onDone} />
        {current ? (
          <AskFirst
            button="Remove goal"
            question="Remove this goal on all your devices? The screen time itself stays."
            action="Remove goal"
            disabled={pending}
            onConfirm={() => remove.mutate({ id: current.goal.id }, done)}
          />
        ) : null}
      </View>
      <Failure error={save.error ?? remove.error} />
    </View>
  );
}

const SUBJECTS = [
  { subject: 'app', label: 'An app', choose: 'Choose an app' },
  { subject: 'project', label: 'A project', choose: 'Choose a project' },
  { subject: 'total', label: 'Total', choose: 'Which screens' },
] as const;

type AboutOption = PickOption<string> & { about: ScreenGoalAbout };

/** What a goal of this kind can be about, and a line under the choice. */
function useAboutOptions(subject: ScreenGoalAbout['subject']): {
  options: AboutOption[];
  hint: string | null;
  error: unknown;
} {
  const apps = useGoalApps(useToday(), subject === 'app');
  const projects = useProjectList();
  if (subject === 'app') {
    return {
      options: (apps.data ?? []).map(({ app, appName, label }) => ({
        value: app,
        label,
        icon: <AppIcon app={app} name={label} />,
        about: { subject, app, appName },
      })),
      hint:
        apps.data?.length === 0
          ? 'No app has screen time in the last 30 days yet.'
          : 'Apps you used in the last 30 days, on the phone and the PC. A PC app’s goal also counts the phone’s app of the same name. A website in a browser can’t have a goal.',
      error: apps.error,
    };
  }
  if (subject === 'project') {
    return {
      options: (projects.data ?? []).map(({ id, name }) => ({
        value: id,
        label: name,
        about: { subject, projectId: id },
      })),
      hint:
        projects.data?.length === 0
          ? 'No projects yet. Make one under Projects, then come back.'
          : null,
      error: projects.error,
    };
  }
  return {
    options: SCREEN_GOAL_DEVICES.map((devices) => ({
      value: devices,
      label: GOAL_DEVICE_LABELS[devices],
      about: { subject, devices },
    })),
    hint: null,
    error: null,
  };
}

function aboutValue(about: ScreenGoalAbout | null): string {
  if (about?.subject === 'app') return about.app;
  return about?.subject === 'project' ? about.projectId : (about?.devices ?? '');
}

/** What the goal is about: an app, a project or a total, the choice in a sheet. */
function GoalAboutPicker(props: {
  about: ScreenGoalAbout | null;
  onPick: (about: ScreenGoalAbout | null) => void;
}) {
  const { onPick } = props;
  const [subject, setSubject] = useState<ScreenGoalAbout['subject']>('app');
  const [choosing, setChoosing] = useState(false);
  const { options, hint, error } = useAboutOptions(subject);
  const selected = aboutValue(props.about);
  const title = SUBJECTS.find((each) => each.subject === subject)?.choose ?? '';
  const chosen = options.find((option) => option.value === selected)?.label;

  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        {SUBJECTS.map((each) => (
          <Chip
            key={each.subject}
            label={each.label}
            active={subject === each.subject}
            menu={false}
            onPress={() => {
              setSubject(each.subject);
              onPick(each.subject === 'total' ? { subject: 'total', devices: 'all' } : null);
            }}
          />
        ))}
      </View>
      {options.length > 0 ? (
        <View className="flex-row">
          <Button
            label={`${chosen ?? title} ▾`}
            accessibilityLabel={chosen ? `${title}: ${chosen}` : title}
            onPress={() => setChoosing(true)}
          />
        </View>
      ) : null}
      {hint ? <Text className="text-sm text-inkMuted">{hint}</Text> : null}
      <PickSheet
        open={choosing ? { title, options, selected } : undefined}
        onPick={(value) => {
          setChoosing(false);
          onPick(options.find((option) => option.value === value)?.about ?? null);
        }}
        onClose={() => setChoosing(false)}
      />
      <Failure error={error} />
    </View>
  );
}
