import { matchShortcut, shortcutText } from '@avchetan/core';
import { type ReactNode, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useShortcuts } from '../queries/taught';
import { useAppLock } from '../services/app-lock';
import { type MobileSource, usesShortcuts } from '../services/capture';
import { Button } from './parts';
import { Text } from './text';

/**
 * A capture shortcut in the box (docs/product/teach-avchetan.md §2): the line saying what Save
 * will log, and a button to save the words as a normal entry instead. While the app is locked
 * the shortcut still works, but the line isn't shown.
 */
export function useShortcut(
  draft: string,
  source: MobileSource,
): { plain: boolean; line: ReactNode } {
  const shortcuts = useShortcuts();
  const locked = useAppLock((state) => state.locked);
  /** The text whose shortcut was turned down. */
  const [declined, setDeclined] = useState<string | null>(null);
  // An empty box, saved or cleared, starts over.
  useEffect(() => {
    if (!draft) setDeclined(null);
  }, [draft]);
  const plain = declined === draft;
  const usable = usesShortcuts(source) && !plain && !locked;
  const match = usable ? matchShortcut(draft, shortcuts.data ?? []) : null;
  const line = match ? (
    <View className="gap-2">
      <Text accessibilityLiveRegion="polite" className="text-sm text-ink">
        {shortcutText(match)}
        <Text className="text-sm text-inkMuted"> · your shortcut</Text>
      </Text>
      <View className="flex-row">
        <Button label="Make it a normal entry" onPress={() => setDeclined(draft)} />
      </View>
    </View>
  ) : null;
  return { plain, line };
}
