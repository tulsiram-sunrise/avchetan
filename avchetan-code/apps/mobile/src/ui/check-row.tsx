import Ionicons from '@expo/vector-icons/Ionicons';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { usePalette } from '../theme/theme';
import { Text } from './text';

/** A box to tick with its words, all of it one button; `children` are smaller lines under them. */
export function CheckRow(props: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  /** Ticked means finished, so its words are struck through. */
  done?: boolean;
  onToggle: (checked: boolean) => void;
  children?: ReactNode;
}) {
  const { label, checked, disabled = false } = props;
  const struck = props.done === true && checked;
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      className="flex-1 flex-row items-start gap-3"
      onPress={() => props.onToggle(!checked)}
    >
      <Ionicons
        name={checked ? 'checkbox' : 'square-outline'}
        size={22}
        color={checked ? palette.accent : palette.inkMuted}
      />
      <View className="flex-1 gap-0.5">
        <Text
          // Android doesn’t draw a line-through that is added to words already shown.
          key={struck ? 'struck' : 'open'}
          className={`text-base ${struck ? 'text-inkMuted line-through' : 'text-ink'}`}
        >
          {label}
        </Text>
        {props.children}
      </View>
    </Pressable>
  );
}
