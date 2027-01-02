import {
  type CommandOutcome,
  findTaught,
  type OpenDeps,
  parseCommand,
  type UsageCommand,
  usedCommand,
} from '@avchetan/core';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { View } from 'react-native';
import { useRecipes } from '../queries/taught';
import { useAppLock } from '../services/app-lock';
import { phoneSuggestions, planPhoneCommand } from '../services/command-plan';
import { phoneCommandDeps } from '../services/commands';
import { openPlace, PHONE_PLACES } from '../services/open-places';
import { useServices } from '../services-context';
import { CommandPlanView } from './command-plan-view';
import { useUnlock } from './lock-screen';
import { Button, Failure } from './parts';
import { Text } from './text';

const PHONE_OPEN: OpenDeps = { platform: 'phone', places: PHONE_PLACES, open: openPlace };

/**
 * The capture box while the text starts with `/` (§14 of tasks-routines-reminders.md): what the
 * command will do, and a button to do it. Task titles are shown only when the app is unlocked.
 */
export function CommandPanel(props: {
  text: string;
  setText: (text: string) => void;
  /** `ranOn` is the text it ran on; the box may hold something else by now. */
  onOutcome: (outcome: CommandOutcome, ranOn: string) => void;
}) {
  const { text, setText, onOutcome } = props;
  const services = useServices();
  const { store } = services;
  const locked = useAppLock((state) => state.locked);
  const unlock = useUnlock();
  const deps = useMemo(() => phoneCommandDeps(services), [services]);
  const openTasks = useQuery({
    queryKey: ['tasks', 'open', 'commands'],
    queryFn: () => store.queries.openTasks(store.db),
    enabled: !locked,
  });
  const recipes = useRecipes(!locked);
  const run = useMutation({
    mutationFn: (args: {
      start: () => Promise<CommandOutcome>;
      ranOn: string;
      used: UsageCommand;
    }) => args.start(),
    onSuccess: (outcome, { ranOn, used }) => {
      services.uses.command(used);
      onOutcome(outcome, ranOn);
    },
  });

  if (locked) {
    return (
      <View className="gap-2">
        <Text className="text-sm text-inkMuted">Unlock to run commands</Text>
        <Button
          label="Unlock"
          disabled={unlock.isPending}
          onPress={() => unlock.mutate('Unlock to run this command')}
        />
      </View>
    );
  }

  const parsed = parseCommand(text);
  if (!parsed || !openTasks.data || !recipes.data) return null;
  const plan = planPhoneCommand(deps, PHONE_OPEN, parsed, openTasks.data, recipes.data);
  const taught = findTaught(parsed, recipes.data) !== undefined;
  const whole = parsed.command || taught;
  const used = usedCommand(parsed, taught);
  const suggestions = whole ? [] : phoneSuggestions(parsed.word, recipes.data);

  return (
    <View className="gap-2">
      {/* Side by side, so your own aren't pushed out of sight. */}
      {suggestions.length > 0 ? (
        <View className="flex-row flex-wrap gap-2">
          {suggestions.map(({ name, taught }) => (
            <Button
              key={name}
              label={taught ? `/${name} · yours` : `/${name}`}
              onPress={() => setText(`/${name} `)}
            />
          ))}
        </View>
      ) : null}
      <CommandPlanView
        key={text}
        text={text}
        plan={plan}
        busy={run.isPending}
        onRun={(start) => run.mutate({ start, ranOn: text, used })}
      />
      <Failure error={run.error} />
    </View>
  );
}
