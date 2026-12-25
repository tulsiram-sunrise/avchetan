import {
  type ColorMode,
  type Density,
  paletteFor,
  THEME_IDS,
  THEMES,
  type ThemeId,
} from '@avchetan/shared';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { TOUCH_TARGET } from '../theme/shape';
import { useScheme } from '../theme/theme';
import { Text } from './text';

/**
 * The theme, light-or-dark and density choices, in More → Appearance and in setup's Choose a look
 * (docs/product/new-look.md §1, §4).
 */

const MODES: { value: ColorMode; label: string }[] = [
  { value: 'system', label: 'System (follow Android)' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const DENSITY_LABELS: { value: Density; label: string }[] = [
  { value: 'comfortable', label: 'Comfortable' },
  { value: 'compact', label: 'Compact' },
];

/** One choice of a group: the whole row is the radio button. */
export function Choice(props: {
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
      style={{ minHeight: TOUCH_TARGET }}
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

/** The six themes, each with its colours, name and what it is like. */
export function ThemeChoices(props: {
  shown: ThemeId | undefined;
  disabled: boolean;
  onChoose: (theme: ThemeId) => void;
}) {
  return THEME_IDS.map((id) => (
    <Choice
      key={id}
      label={`${THEMES[id].name}. ${THEMES[id].tagline}`}
      checked={props.shown === id}
      disabled={props.disabled}
      onPress={() => props.onChoose(id)}
    >
      <View className="flex-row items-center gap-3">
        <Swatch id={id} />
        <View className="flex-1">
          <Text className="text-base font-medium text-ink">{THEMES[id].name}</Text>
          <Text className="text-sm text-inkMuted">{THEMES[id].tagline}</Text>
        </View>
      </View>
    </Choice>
  ));
}

/** System, Light or Dark. */
export function ModeChoices(props: {
  mode: ColorMode | undefined;
  disabled: boolean;
  onChoose: (mode: ColorMode) => void;
}) {
  return MODES.map((mode) => (
    <Choice
      key={mode.value}
      label={mode.label}
      checked={props.mode === mode.value}
      disabled={props.disabled}
      onPress={() => props.onChoose(mode.value)}
    />
  ));
}

/** Comfortable or Compact. */
export function DensityChoices(props: {
  density: Density | undefined;
  disabled: boolean;
  onChoose: (density: Density) => void;
}) {
  return DENSITY_LABELS.map((density) => (
    <Choice
      key={density.value}
      label={density.label}
      checked={props.density === density.value}
      disabled={props.disabled}
      onPress={() => props.onChoose(density.value)}
    />
  ));
}
