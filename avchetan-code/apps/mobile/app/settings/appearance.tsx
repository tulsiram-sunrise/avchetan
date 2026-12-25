import { shownTheme } from '@avchetan/core';
import { defaultLayout, LAYOUT_IDS, type LayoutId, THEMES, type ThemeId } from '@avchetan/shared';
import { ScrollView, Switch, View } from 'react-native';
import { TAB_BAR_LABELS } from '../../src/navigation/tab-bars';
import { useAppearance, useSaveDeviceAppearance } from '../../src/queries/appearance';
import { useAction } from '../../src/queries/entries';
import { usePalette } from '../../src/theme/theme';
import { Choice, ModeChoices, ThemeChoices } from '../../src/ui/appearance-choices';
import { ColoursSection } from '../../src/ui/appearance-colours';
import { Failure, SectionTitle } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';

/** More → Appearance (docs/product/new-look.md §1, §6): theme (synced), tabs, light or dark, colours. */
export default function AppearanceScreen() {
  const appearance = useAppearance();
  const saveDevice = useSaveDeviceAppearance();
  const setSynced = useAction('appearance.setTheme');
  const palette = usePalette();
  const data = appearance.data;
  const shown = data ? shownTheme(data).id : undefined;
  const ownHere = data?.ownTheme != null;
  const busy = !appearance.isSuccess || saveDevice.isPending || setSynced.isPending;
  const chooseTheme = (theme: ThemeId) =>
    ownHere ? saveDevice.mutate({ ownTheme: theme }) : setSynced.mutate({ theme });
  const themesOwn = shown ? TAB_BAR_LABELS[defaultLayout(THEMES[shown], 'phone')] : '';

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="pb-12">
      <SectionTitle title="Theme" />
      <Text className="px-4 pb-2 text-sm text-inkMuted">
        {ownHere
          ? 'This phone keeps its own theme. Your other devices keep theirs.'
          : 'Your other devices change to the theme you pick here.'}
      </Text>
      <ThemeChoices shown={shown} disabled={busy} onChoose={chooseTheme} />
      <View className="flex-row items-center justify-between gap-3 px-4 py-3">
        <Text className="flex-1 text-base text-ink">Use a different theme on this phone</Text>
        <Switch
          accessibilityLabel="Use a different theme on this phone"
          value={ownHere}
          disabled={busy}
          trackColor={{ true: palette.accent, false: palette.line }}
          onValueChange={(on) => saveDevice.mutate({ ownTheme: on ? (shown ?? null) : null })}
        />
      </View>

      <SectionTitle title="Tabs" />
      <Text className="px-4 pb-2 text-sm text-inkMuted">
        The tabs along the bottom. This phone only.
      </Text>
      {([null, ...LAYOUT_IDS] as const).map((layout: LayoutId | null) => (
        <Choice
          key={layout ?? 'theme'}
          label={layout ? TAB_BAR_LABELS[layout] : `The theme's own: ${themesOwn}`}
          checked={data !== undefined && data.layout === layout}
          disabled={busy}
          onPress={() => saveDevice.mutate({ layout })}
        />
      ))}

      <SectionTitle title="Light or dark" />
      <Text className="px-4 pb-2 text-sm text-inkMuted">This phone only.</Text>
      <ModeChoices
        mode={data?.mode}
        disabled={busy}
        onChoose={(mode) => saveDevice.mutate({ mode })}
      />
      <ColoursSection />
      <View className="p-4">
        <Failure error={saveDevice.error ?? setSynced.error ?? appearance.error} />
      </View>
    </ScrollView>
  );
}
