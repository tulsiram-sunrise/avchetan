import { useFocusEffect, useNavigation } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { BackHandler, Pressable, ScrollView, View } from 'react-native';
import { INSTALLED_VERSION, useNewVersion } from '../../src/queries/new-version';
import { usePalette } from '../../src/theme/theme';
import { CaptureButton } from '../../src/ui/capture-button';
import { MenuGroups, MenuResults } from '../../src/ui/menu-list';
import { Text, TextInput } from '../../src/ui/text';

/**
 * The words in the box (docs/product/more-search.md): kept while a page opened from here covers
 * the tab, cleared by Back and by going to another tab.
 */
function useMenuWords() {
  const navigation = useNavigation();
  const [words, setWords] = useState('');
  const some = words !== '';

  useFocusEffect(
    useCallback(() => {
      if (!some) return;
      const back = BackHandler.addEventListener('hardwareBackPress', () => {
        setWords('');
        return true;
      });
      return () => back.remove();
    }, [some]),
  );

  useEffect(
    () =>
      navigation.addListener('blur', () => {
        // Also sent when a page covers the tabs; then this tab is still the chosen one.
        const tabs = navigation.getState();
        if (tabs && tabs.routes[tabs.index]?.name !== 'more') setWords('');
      }),
    [navigation],
  );

  return [words, setWords] as const;
}

export default function MoreScreen() {
  const newer = useNewVersion().data;
  const [words, setWords] = useMenuWords();
  const typed = words.trim();
  return (
    <View className="flex-1 bg-surface">
      <SearchBox words={words} onWords={setWords} />
      {/* Its own list for results, so they start at the top. Room at the end so the last rows
          scroll clear of the + button. */}
      <ScrollView
        key={typed ? 'results' : 'menu'}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pb-24"
      >
        {typed ? <MenuResults typed={typed} /> : <MenuGroups />}
        {typed ? null : (
          <Text className="p-4 text-sm text-inkMuted">
            Avchetan {INSTALLED_VERSION}
            {newer ? `. ${newer.version} is out: see About.` : ''}
          </Text>
        )}
      </ScrollView>
      <CaptureButton />
    </View>
  );
}

function SearchBox(props: { words: string; onWords: (words: string) => void }) {
  const palette = usePalette();
  return (
    <View className="px-4 py-3">
      <View className="flex-row items-center rounded-lg border border-line bg-surfaceRaised">
        <TextInput
          accessibilityLabel="Search pages and settings"
          placeholder="Search pages and settings"
          placeholderTextColor={palette.inkMuted}
          autoCorrect={false}
          returnKeyType="search"
          className="flex-1 px-3 py-2.5 text-base text-ink"
          value={props.words}
          onChangeText={props.onWords}
        />
        {props.words ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear the search"
            hitSlop={8}
            className="px-4 py-2"
            onPress={() => props.onWords('')}
          >
            <Text className="text-base text-inkMuted">✕</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}
