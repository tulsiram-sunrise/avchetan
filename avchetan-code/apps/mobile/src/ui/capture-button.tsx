import Ionicons from '@expo/vector-icons/Ionicons';
import { router } from 'expo-router';
import { Pressable } from 'react-native';
import { TAB_BARS } from '../navigation/tab-bars';
import { useShownAppearance } from '../queries/appearance';
import { usePalette } from '../theme/theme';

/** Whether the tab bar shown has its own ✎ tab, which opens the capture sheet. */
export function useHasWriteTab(): boolean {
  const layout = useShownAppearance()?.layout;
  return layout !== undefined && TAB_BARS[layout].tabs.includes('write');
}

/** Floating button that opens the capture sheet; hidden when the tab bar has a ✎ tab. */
export function CaptureButton() {
  const palette = usePalette();
  const hasWriteTab = useHasWriteTab();
  if (hasWriteTab) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Add an entry"
      className="absolute bottom-5 right-5 h-14 w-14 items-center justify-center rounded-full bg-accent"
      onPress={() => router.push('/capture')}
    >
      <Ionicons name="add" size={28} color={palette.onAccent} />
    </Pressable>
  );
}

/** The add button on screen, for text that names it: the ✎ tab or the round +. */
export function useAddSymbol(): '✎' | '+' {
  return useHasWriteTab() ? '✎' : '+';
}
