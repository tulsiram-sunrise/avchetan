import { shownTheme } from '@avchetan/core';
import {
  type ColorMode,
  defaultLayout,
  LAYOUT_IDS,
  type LayoutId,
  paletteFor,
  THEME_IDS,
  THEMES,
  type ThemeId,
} from '@avchetan/shared';
import type { ReactNode } from 'react';
import { Pressable, ScrollView, Switch, View } from 'react-native';
import { TAB_BAR_LABELS } from '../../src/navigation/tab-bars';
import { useAppearance, useSaveDeviceAppearance } from '../../src/queries/appearance';
import { useAction } from '../../src/queries/entries';
import { usePalette, useScheme } from '../../src/theme/theme';
import { Failure, SectionTitle } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';

const MODES: { value: ColorMode; label: string }[] = [
  { value: 'system', label: 'System (follow Android)' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

/** One choice of a group: the whole row is the radio button. */
function Choice(props: {
  label: string;
  checked: boolean;
  disabled: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={props.label}
      accessibilityState={{ checked: props.checked, disabled: props.disabled }}
      disabled={props.disabled}
      className="flex-row items-center gap-3 border-b border-line bg-surfaceRaised px-4 py-3"
      onPress={props.onPress}
    >
      <View
        className={`h-5 w-5 items-center justify-center rounded-full border-2 ${
          props.checked ? 'border-accent' : 'border-line'
        }`}
      >
        {props.checked ? <View className="h-2.5 w-2.5 rounded-full bg-accent" /> : null}
      </View>
      <View className="flex-1">
        {props.children ?? <Text className="text-base text-ink">{props.label}</Text>}
      </View>
    </Pressable>
  );
}

/** A theme's page, panel and accent colours, as three dots. */
function Swatch({ id }: { id: ThemeId }) {
  const palette = paletteFor(THEMES[id], useScheme());
  return (
    <View className="flex-row gap-1">
      {[palette.surface, palette.surfaceRaised, palette.accent].map((color) => (
        <View
          key={color}
          className="h-3.5 w-3.5 rounded-full border border-line"
          style={{ backgroundColor: color }}
        />
      ))}
    </View>
  );
}

/** More → Appearance (docs/product/new-look.md §1): theme (synced), tabs and light or dark. */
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
      {THEME_IDS.map((id) => (
        <Choice
          key={id}
          label={`${THEMES[id].name}. ${THEMES[id].tagline}`}
          checked={shown === id}
          disabled={busy}
          onPress={() => chooseTheme(id)}
        >
          <View className="flex-row items-center gap-3">
            <Swatch id={id} />
            <View className="flex-1">
              <Text className="text-base font-medium text-ink">{THEMES[id].name}</Text>
              <Text className="text-sm text-inkMuted">{THEMES[id].tagline}</Text>
            </View>
          </View>
        </Choice>
      ))}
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
      {MODES.map((mode) => (
        <Choice
          key={mode.value}
          label={mode.label}
          checked={data?.mode === mode.value}
          disabled={busy}
          onPress={() => saveDevice.mutate({ mode: mode.value })}
        />
      ))}
      <View className="p-4">
        <Failure error={saveDevice.error ?? setSynced.error ?? appearance.error} />
      </View>
    </ScrollView>
  );
}
