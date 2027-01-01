import {
  draftFromRule,
  newRuleDraft,
  type RuleDraft,
  ruleFromDraft,
  type ScheduleFields,
} from '@avchetan/core';
import { type Routine, routineHoldsTasks, routineRule } from '@avchetan/db/sqlite';
import { describeRepeatRule, isValidLocalTime } from '@avchetan/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { useToday } from '../queries/days';
import { Button, Chip, Field } from './parts';
import { RoutineTimes, type RoutineTimesState } from './routine-times';
import { RuleEditor } from './rule-editor';
import { Text } from './text';

type FormState = {
  title: string;
  kind: ScheduleFields['kind'];
  rule: RuleDraft;
} & RoutineTimesState;

/** What the fields start from; a new routine gives nothing. */
type Initial = Partial<Omit<ScheduleFields, 'repeatRule'>> & {
  repeatRule?: ScheduleFields['repeatRule'] | null;
};

function formFor(initial: Initial, today: string): FormState {
  const { repeatRule } = initial;
  return {
    title: initial.title ?? '',
    kind: initial.kind ?? 'confirm',
    rule: repeatRule ? draftFromRule(repeatRule) : newRuleDraft(today),
    timed: Boolean(initial.windowStart),
    windowStart: initial.windowStart ?? '08:00',
    windowEnd: initial.windowEnd ?? '09:00',
    holdsTasks: initial.holdsTasks ?? false,
  };
}

export const routineFieldsOf = (routine: Routine): Initial => ({
  title: routine.title,
  kind: routine.kind === 'assumed' ? 'assumed' : 'confirm',
  repeatRule: routineRule(routine),
  windowStart: routine.windowStart,
  windowEnd: routine.windowEnd,
  holdsTasks: routineHoldsTasks(routine),
});

function problemOf(form: FormState): string | null {
  if (!form.title.trim()) return 'Give it a name.';
  const rule = ruleFromDraft(form.rule);
  if (!rule.ok) return rule.problem;
  const timesRead = isValidLocalTime(form.windowStart) && isValidLocalTime(form.windowEnd);
  return form.timed && !timesRead ? 'Set both times as HH:MM, such as 22:30.' : null;
}

/** A routine's name, kind, days and times; what the button does is up to the screen. */
export function RoutineFieldsForm(props: {
  initial: Initial;
  saveLabel?: string;
  saving?: boolean;
  onSave: (fields: ScheduleFields) => void;
  onCancel?: () => void;
}) {
  const today = useToday();
  const saving = props.saving ?? false;
  const [form, setForm] = useState(() => formFor(props.initial, today));
  const set = (change: Partial<FormState>) => setForm((f) => ({ ...f, ...change }));
  const rule = ruleFromDraft(form.rule);
  const problem = problemOf(form);

  const save = () => {
    if (problem || !rule.ok) return;
    props.onSave({
      title: form.title,
      kind: form.kind,
      repeatRule: rule.rule,
      windowStart: form.timed ? form.windowStart : null,
      windowEnd: form.timed ? form.windowEnd : null,
      holdsTasks: form.holdsTasks,
    });
  };

  return (
    <View className="gap-4">
      <Field
        label="Name"
        autoCapitalize="sentences"
        placeholder="Water plants"
        value={form.title}
        onChangeText={(title) => set({ title })}
      />
      <View className="gap-1.5">
        <Text className="text-sm text-ink">Kind</Text>
        <View className="flex-row flex-wrap gap-2">
          <Chip
            label="Tick it off"
            menu={false}
            active={form.kind === 'confirm'}
            onPress={() => set({ kind: 'confirm' })}
          />
          <Chip
            label="Assumed"
            menu={false}
            active={form.kind === 'assumed'}
            onPress={() => set({ kind: 'assumed' })}
          />
        </View>
        <Text className="text-xs text-inkMuted">
          {form.kind === 'confirm'
            ? 'A chore you do and tick off, such as watering the plants.'
            : 'It happens unless an entry says otherwise, such as sleep or work hours.'}
        </Text>
      </View>
      <RuleEditor draft={form.rule} onChange={(draft) => set({ rule: draft })} />
      <RoutineTimes value={form} onChange={set} />
      <Text accessibilityLiveRegion="polite" className="text-sm text-inkMuted">
        {problem ?? (rule.ok ? describeRepeatRule(rule.rule) : '')}
      </Text>
      <View className="flex-row gap-2">
        <Button
          primary
          label={saving ? 'Saving…' : (props.saveLabel ?? 'Save')}
          disabled={problem !== null || saving}
          onPress={save}
        />
        {props.onCancel ? <Button label="Cancel" onPress={props.onCancel} /> : null}
      </View>
    </View>
  );
}
