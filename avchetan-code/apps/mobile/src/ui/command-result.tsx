import type { CommandOutcome, ShownList } from '@avchetan/core';
import { useMutation } from '@tanstack/react-query';
import { View } from 'react-native';
import { useAppLock } from '../services/app-lock';
import { useServices } from '../services-context';
import { Button, Failure } from './parts';
import { Text } from './text';

/** What the last command did, with its Undo and what it was asked to show. */
export function CommandResult(props: {
  outcome: CommandOutcome;
  onOutcome: (outcome: CommandOutcome) => void;
}) {
  const { outcome, onOutcome } = props;
  const services = useServices();
  const locked = useAppLock((state) => state.locked);
  const undo = useMutation({
    mutationFn: async (take: NonNullable<CommandOutcome['undo']>) => {
      const entry = services.undo.find(take);
      return (entry && (await services.undo.run(entry))) ?? 'Already undone';
    },
    onSuccess: (message) => onOutcome({ message, undo: null }),
  });
  // Task titles and entries are never shown while locked.
  if (locked) return <Text className="text-sm text-ink">Done. Avchetan is locked</Text>;
  return (
    <View className="gap-2">
      <View className="flex-row items-center gap-3">
        <Text accessibilityLiveRegion="polite" className="flex-1 text-sm text-ink">
          {outcome.message}
        </Text>
        {outcome.undo ? (
          <Button
            label="Undo"
            disabled={undo.isPending}
            onPress={() => outcome.undo && undo.mutate(outcome.undo)}
          />
        ) : null}
      </View>
      <Failure error={undo.error} />
      {outcome.lists?.map((list, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a finished result never reorders
        <ShownLines key={index} list={list} />
      ))}
    </View>
  );
}

/** What one `show` step found. */
function ShownLines({ list }: { list: ShownList }) {
  return (
    <View>
      <Text accessibilityRole="header" className="text-sm font-medium text-ink">
        {list.title}
      </Text>
      {list.lines.length === 0 ? <Text className="text-sm text-inkMuted">Nothing</Text> : null}
      {list.lines.map((line) => (
        <Text key={line.id} numberOfLines={2} className="text-sm text-ink">
          • {line.text}
        </Text>
      ))}
      {list.more > 0 ? <Text className="text-sm text-inkMuted">and {list.more} more</Text> : null}
    </View>
  );
}
