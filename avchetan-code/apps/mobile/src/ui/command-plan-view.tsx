import { type CommandOutcome, type CommandPlan, confirmKey, type PlannedRun } from '@avchetan/core';
import { useState } from 'react';
import { View } from 'react-native';
import { Button } from './parts';
import { Text } from './text';

const CHOOSE_TEXT = {
  task: { intro: 'Several tasks match. Tap the one you did', verb: 'Done:' },
  page: { intro: 'Several pages fit. Tap the one to open', verb: 'Open' },
} as const;

/**
 * What the typed command will do, with a button for it. One with several changes lists them and
 * waits for a second tap, which runs exactly what was listed (teach-avchetan.md §1). Give it the
 * text as its `key`, so new text starts over.
 */
export function CommandPlanView(props: {
  text: string;
  plan: CommandPlan;
  busy: boolean;
  onRun: (start: () => Promise<CommandOutcome>) => void;
}) {
  const { text, plan, busy, onRun } = props;
  const [confirming, setConfirming] = useState<string | null>(null);
  const press = (run: PlannedRun, choice = 0) =>
    run.confirm ? setConfirming(confirmKey(text, choice, run)) : onRun(run.run);

  const runs: readonly PlannedRun[] =
    plan.kind === 'run' ? [plan] : plan.kind === 'choose' ? plan.options : [];
  const armed = runs.find((run, index) => confirming === confirmKey(text, index, run));
  if (armed) {
    return (
      <Confirm
        run={armed}
        busy={busy}
        onRun={() => onRun(armed.run)}
        onCancel={() => setConfirming(null)}
      />
    );
  }

  switch (plan.kind) {
    case 'hint':
      return <Text className="text-sm text-inkMuted">{plan.text}</Text>;
    case 'error':
      return (
        <Text accessibilityRole="alert" className="text-sm text-danger">
          {plan.message}
        </Text>
      );
    case 'run':
      return (
        <View className="gap-2">
          <Steps run={plan} />
          <Button
            primary
            label={isLong(plan) ? `Run ${plan.label}` : plan.label}
            disabled={busy}
            onPress={() => press(plan)}
          />
        </View>
      );
    case 'choose':
      return (
        <View className="gap-2">
          <Text className="text-sm text-inkMuted">{CHOOSE_TEXT[plan.pick].intro}</Text>
          {plan.options.map((option, index) => (
            <Button
              key={option.key}
              label={`${CHOOSE_TEXT[plan.pick].verb} ${option.label}`}
              disabled={busy}
              onPress={() => press(option, index)}
            />
          ))}
        </View>
      );
    case 'ask_ai':
      return null;
  }
}

const isLong = ({ steps = [] }: PlannedRun) => steps.length > 1;

/** A taught command's steps, when it has several. */
function Steps({ run }: { run: PlannedRun }) {
  if (!isLong(run)) return null;
  return (
    <View>
      {run.steps?.map((step, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: steps keep their order, and may repeat
        <Text key={index} className="text-sm text-ink">
          {index + 1}. {step.text}
        </Text>
      ))}
    </View>
  );
}

/** The second tap. Cancel takes the first button's place, so a double tap changes nothing. */
function Confirm(props: {
  run: PlannedRun;
  busy: boolean;
  onRun: () => void;
  onCancel: () => void;
}) {
  const { run, busy } = props;
  const changes = run.steps?.filter((step) => step.changes).length ?? 0;
  return (
    <View className="gap-2">
      <Steps run={run} />
      <Button label="Cancel" disabled={busy} onPress={props.onCancel} />
      <Button
        primary
        label={`Yes, make ${changes} changes`}
        disabled={busy}
        onPress={props.onRun}
      />
    </View>
  );
}
