import type { ReactNode } from 'react';
import { Modal, Pressable, ScrollView } from 'react-native';
import { useReduceMotion } from '../theme/motion';
import { Text } from './text';

export type PickOption<T> = { value: T; label: string; icon?: ReactNode };

/** A list sliding up from the bottom to pick one option; the chosen one has a ✓. */
export function PickSheet<T>(props: {
  /** Undefined hides the sheet. */
  open: { title: string; options: readonly PickOption<T>[]; selected: T } | undefined;
  onPick: (value: T) => void;
  onClose: () => void;
}) {
  const { open } = props;
  const still = useReduceMotion();
  return (
    <Modal
      visible={open !== undefined}
      transparent
      animationType={still ? 'none' : 'fade'}
      onRequestClose={props.onClose}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Close"
        className="flex-1 justify-end"
        style={{ backgroundColor: 'rgba(0, 0, 0, 0.4)' }}
        onPress={props.onClose}
      >
        {open ? (
          // Only stops a tap on the sheet from closing it; nothing to say or press.
          <Pressable
            accessible={false}
            className="rounded-t-2xl bg-surfaceRaised pb-6"
            style={{ maxHeight: '70%' }}
          >
            <Text className="px-4 pb-2 pt-4 text-base font-semibold text-ink">{open.title}</Text>
            <ScrollView>
              {open.options.map((option) => (
                <Pressable
                  key={String(option.value ?? '(any)')}
                  accessibilityRole="button"
                  accessibilityState={{ selected: option.value === open.selected }}
                  className="flex-row items-center gap-3 border-b border-line px-4 py-3"
                  onPress={() => props.onPick(option.value)}
                >
                  {option.icon}
                  <Text className="flex-1 text-base text-ink">{option.label}</Text>
                  {option.value === open.selected ? (
                    <Text className="text-base text-accent">✓</Text>
                  ) : null}
                </Pressable>
              ))}
            </ScrollView>
          </Pressable>
        ) : null}
      </Pressable>
    </Modal>
  );
}
