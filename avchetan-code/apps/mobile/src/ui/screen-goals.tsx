import {
  goalAbout,
  goalFields,
  goalOn,
  goalProgressText,
  goalRuleText,
  type ScreenGoalAbout,
} from '@avchetan/core';
import { useState } from 'react';
import { Switch, View } from 'react-native';
import { useScreenGoals, useToday } from '../queries/days';
import { useAction } from '../queries/entries';
import { Button, Failure } from './parts';
import { GoalForm } from './screen-goal-form';
import { Text } from './text';

/** Today's progress on the Screen time card, open or not (screen-time-goals.md §1). */
export function GoalLines({ today }: { today: string }) {
  const shown = (useScreenGoals(today).data ?? []).filter(({ goal }) => goal.onCard);
  if (shown.length === 0) return null;
  return (
    <View className="gap-0.5 px-4 pb-2">
      {shown.map((each) => {
        const text = goalProgressText(each);
        const mark = each.state === 'passed' ? '! ' : each.state === 'reached' ? '✓ ' : '';
        return (
          <Text
            key={each.goal.id}
            accessibilityLabel={`Goal, ${each.name}: ${text}`}
            className="text-sm text-ink"
          >
            {mark}
            {each.name}{' '}
            <Text className={each.state === 'passed' ? 'font-medium text-ink' : 'text-inkMuted'}>
              {text}
            </Text>
          </Text>
        );
      })}
    </View>
  );
}

/**
 * **Set a goal** or **Change goal** for an app or a project on the card, and what it is now. A
 * project's button names it, as it stands under the project's apps.
 */
export function SetGoal(props: { about: ScreenGoalAbout; name: string; today: string }) {
  const { about, name } = props;
  const goals = useScreenGoals(props.today);
  const [open, setOpen] = useState(false);
  const current = goalOn(goals.data ?? [], about);
  if (open) {
    return (
      <GoalForm about={{ goal: about, name }} current={current} onDone={() => setOpen(false)} />
    );
  }
  const full = `${current ? 'Change the' : 'Set a'} goal for ${name}`;
  const short = current ? 'Change goal' : 'Set a goal';
  return (
    <View className="flex-row flex-wrap items-center gap-2">
      <Button
        label={about.subject === 'project' ? full : short}
        accessibilityLabel={full}
        disabled={!goals.isSuccess}
        onPress={() => setOpen(true)}
      />
      {current ? <Text className="text-xs text-inkMuted">{goalRuleText(current)}</Text> : null}
    </View>
  );
}

/** More → Screen time settings → **Goals**: every goal, on every device. */
export function GoalsSetting() {
  const goals = useScreenGoals(useToday());
  const save = useAction('screen.saveGoal');
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const close = () => setEditing(null);
  return (
    <View className="gap-3">
      <View className="gap-1">
        <Text accessibilityRole="header" className="text-base text-ink">
          Goals
        </Text>
        <Text className="text-sm text-inkMuted">
          For each day, on all your devices: an app, a project or your total, at most or at least.
          Avchetan shows how far you are and never blocks anything.
        </Text>
      </View>
      {(goals.data ?? []).map((each) =>
        editing === each.goal.id ? (
          <GoalForm
            key={each.goal.id}
            about={{ goal: goalAbout(each), name: each.name }}
            current={each}
            onDone={close}
          />
        ) : (
          <View key={each.goal.id} className="gap-1">
            <View className="flex-row items-center gap-2">
              <View className="flex-1">
                <Text className="text-sm text-ink">{each.name}</Text>
                <Text className="text-sm text-inkMuted">{goalRuleText(each)}</Text>
              </View>
              <Button
                label="Change"
                accessibilityLabel={`Change the goal for ${each.name}`}
                onPress={() => setEditing(each.goal.id)}
              />
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="text-sm text-ink">On the card</Text>
              <Switch
                accessibilityLabel={`Show the goal for ${each.name} on the card`}
                value={each.goal.onCard}
                disabled={save.isPending}
                onValueChange={(onCard) => save.mutate({ goal: { ...goalFields(each), onCard } })}
              />
            </View>
          </View>
        ),
      )}
      {editing === 'new' ? (
        <GoalForm onDone={close} />
      ) : (
        <View className="flex-row">
          <Button label="Add a goal…" onPress={() => setEditing('new')} />
        </View>
      )}
      <Failure error={goals.error ?? save.error} />
    </View>
  );
}
