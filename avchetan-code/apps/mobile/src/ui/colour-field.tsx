import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { usePalette } from '../theme/theme';
import { Text, TextInput } from './text';

const HEX = /^#[0-9a-f]{6}$/i;

function Swatch(props: {
  color: string;
  label: string;
  chosen: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.label}
      accessibilityState={{ selected: props.chosen, disabled: props.disabled }}
      disabled={props.disabled}
      // A 32 dp circle with room around it: at least 48 dp to press.
      hitSlop={8}
      onPress={props.onPick}
      className={`rounded-full p-0.5 ${props.chosen ? 'border-2 border-accent' : 'border-2 border-transparent'}`}
    >
      {/* The swatch's colour is the data shown, so it is set here, not from a class. */}
      <View
        className="h-7 w-7 rounded-full border border-line"
        style={{ backgroundColor: props.color }}
      />
    </Pressable>
  );
}

/**
 * One colour to pick on the phone (docs/product/new-look.md §6): the theme's own first, then
 * swatches that suit it, and a box for a `#hex` code. `chosen` is the colour you set, or undefined
 * while the theme's own shows; `onChange(null)` goes back to it.
 */
export function ColourField(props: {
  label: string;
  defaultColour: string;
  chosen: string | undefined;
  swatches: readonly string[];
  problems: readonly string[];
  disabled: boolean;
  onChange: (colour: string | null) => void;
}) {
  const { label, chosen, disabled } = props;
  const palette = usePalette();
  const shown = chosen ?? props.defaultColour;
  const [draft, setDraft] = useState(shown);
  useEffect(() => setDraft(shown), [shown]);

  return (
    <View className="gap-2 border-b border-line bg-surfaceRaised px-4 py-3">
      <View className="flex-row items-center justify-between">
        <Text className="text-base text-ink">{label}</Text>
        <TextInput
          accessibilityLabel={`${label} as a hex code`}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!disabled}
          maxLength={7}
          value={draft}
          placeholderTextColor={palette.inkMuted}
          className="w-28 rounded-lg border border-line bg-surface px-3 py-1.5 text-sm text-ink"
          onChangeText={(text) => {
            const value = text.trim();
            setDraft(value);
            if (HEX.test(value) && value.toLowerCase() !== shown) {
              props.onChange(value.toLowerCase());
            }
          }}
        />
      </View>
      <View className="flex-row flex-wrap gap-1.5">
        <Swatch
          color={props.defaultColour}
          label={`${label}: the theme's own`}
          chosen={chosen === undefined}
          disabled={disabled}
          onPick={() => props.onChange(null)}
        />
        {props.swatches.map((colour) => (
          <Swatch
            key={colour}
            color={colour}
            label={`${label}: ${colour}`}
            chosen={chosen === colour}
            disabled={disabled}
            onPick={() => props.onChange(colour)}
          />
        ))}
      </View>
      {props.problems.map((problem) => (
        <Text key={problem} accessibilityLiveRegion="polite" className="text-sm text-warn">
          {problem}
        </Text>
      ))}
    </View>
  );
}
