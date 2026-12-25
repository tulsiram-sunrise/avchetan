import { shownTheme } from '@avchetan/core';
import { ScrollView, View } from 'react-native';
import { useAppearance, useSaveDeviceAppearance } from '../queries/appearance';
import { useAction } from '../queries/entries';
import { ModeChoices, ThemeChoices } from './appearance-choices';
import { Button, Failure, SectionTitle } from './parts';
import { Text } from './text';

/**
 * Setup's first step on a new install (docs/product/new-look.md §4): the six themes and light or
 * dark, Classic already picked, so Next keeps it. A pick shows at once; the theme syncs.
 */
export function ChooseLook(props: { onNext: () => void }) {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceAppearance();
  const setSynced = useAction('appearance.setTheme');
  const data = appearance.data;
  const busy = !appearance.isSuccess || saveDevice.isPending || setSynced.isPending;
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="pb-12">
      <View className="gap-1 p-4">
        <Text accessibilityRole="header" font="heading" className="text-lg font-semibold text-ink">
          Choose a look
        </Text>
        <Text className="text-sm text-inkMuted">
          You can change it any time under More → Appearance.
        </Text>
      </View>
      <SectionTitle title="Theme" />
      <ThemeChoices
        shown={data ? shownTheme(data).id : undefined}
        disabled={busy}
        onChoose={(theme) => setSynced.mutate({ theme })}
      />
      <SectionTitle title="Light or dark" />
      <ModeChoices
        mode={data?.mode}
        disabled={busy}
        onChoose={(mode) => saveDevice.mutate({ mode })}
      />
      <View className="gap-2 p-4">
        <Button primary label="Next" disabled={busy} onPress={props.onNext} />
        <Failure error={saveDevice.error ?? setSynced.error ?? appearance.error} />
      </View>
    </ScrollView>
  );
}
