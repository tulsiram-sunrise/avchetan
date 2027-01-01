import type { TaughtItem } from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import { ScrollView, Switch, View } from 'react-native';
import { openGuidePage } from '../../src/help';
import { deleteTaughtNow, useSetTaughtEnabled, useTaught } from '../../src/queries/taught';
import { useServices } from '../../src/services-context';
import { Button, Failure } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';
import { useUndo } from '../../src/ui/undo-bar';

const log = createLogger('settings');

/** More → Settings → Taught (docs/product/teach-avchetan.md §4): the PC teaches, the phone runs. */
export default function TaughtScreen() {
  const taught = useTaught();
  const undo = useUndo();
  const rows = (taught.data ?? []).filter(({ recipe }) => !undo.isHidden(recipe.id));
  return (
    // Room at the end so the last row scrolls clear of the undo message.
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="pb-40">
      <View className="gap-4 p-4">
        <Text className="text-sm text-inkMuted">
          Your own commands and shortcuts. In the capture box, a command such as /leaving does
          several things at once, and a shortcut such as gym or gym 45 logs an activity. Neither
          needs the AI. Make and change them on your PC, in Settings → Capture box → Taught; they
          come here with a sync.{' '}
          <Text
            accessibilityRole="link"
            className="text-accent underline"
            onPress={() =>
              void openGuidePage('teach-avchetan').catch(() => log.warn('could not open the guide'))
            }
          >
            How it works
          </Text>
        </Text>
        <Failure error={taught.error} />
        {taught.isSuccess && rows.length === 0 ? (
          <Text className="text-sm text-inkMuted">Nothing taught yet.</Text>
        ) : null}
      </View>
      {rows.map((item) => (
        <TaughtRow key={item.recipe.id} item={item} />
      ))}
    </ScrollView>
  );
}

function TaughtRow({ item }: { item: TaughtItem }) {
  const { recipe, summary, problem } = item;
  const name = recipe.kind === 'command' ? `/${recipe.name}` : recipe.name;
  const services = useServices();
  const setEnabled = useSetTaughtEnabled();
  const undo = useUndo();
  return (
    <View className="gap-1 border-b border-line bg-surfaceRaised px-4 py-3">
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <Text className="text-base font-medium text-ink">{name}</Text>
          <Text className="text-sm text-inkMuted">
            {recipe.kind === 'command' ? 'Command' : 'Shortcut'}
            {summary ? ` · ${summary}` : ''}
          </Text>
        </View>
        <Switch
          accessibilityLabel={`Use ${name}`}
          value={recipe.enabled}
          disabled={setEnabled.isPending}
          onValueChange={(enabled) => setEnabled.mutate({ id: recipe.id, enabled })}
        />
      </View>
      {problem ? <Text className="text-sm text-danger">{problem}</Text> : null}
      <Failure error={setEnabled.error} />
      <View className="flex-row pt-1">
        <Button
          danger="plain"
          label="Delete"
          accessibilityLabel={`Delete ${name}`}
          onPress={() =>
            undo.offer({
              key: recipe.id,
              message: `Deleted ${name}`,
              commit: () => deleteTaughtNow(services, recipe.id),
            })
          }
        />
      </View>
    </View>
  );
}
