import { createLogger } from '@avchetan/shared';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { AccessibilityInfo, Pressable, View } from 'react-native';
import { openGuide, openReportProblem } from '../help';
import { MENU, type MenuItem } from '../navigation/menu';
import { searchMenu } from '../services/menu-search';
import { useSearchState } from '../stores/search';
import { SectionTitle } from './parts';
import { Text } from './text';

const log = createLogger('more');

/** The count is spoken once the typing pauses, not after every letter. */
const SPEAK_PAUSE_MS = 700;

const LINKS = {
  guide: { open: openGuide, failure: 'could not open the guide' },
  report: { open: openReportProblem, failure: 'could not open the issue form' },
};

function openItem(item: MenuItem): void {
  if ('href' in item) {
    router.push(item.href);
    return;
  }
  const { open, failure } = LINKS[item.link];
  void open().catch(() => log.warn(failure));
}

function MenuRow({ item, settings = [] }: { item: MenuItem; settings?: readonly string[] }) {
  return (
    <Pressable
      accessibilityRole={'href' in item ? 'button' : 'link'}
      accessibilityLabel={[item.title, item.hint, ...settings].join(', ')}
      className="border-b border-line bg-surfaceRaised p-4"
      onPress={() => openItem(item)}
    >
      <Text className="text-base text-ink">{item.title}</Text>
      <Text className="text-sm text-inkMuted">{item.hint}</Text>
      {settings.map((name) => (
        <Text key={name} className="pt-1 text-sm text-ink">
          {`›  ${name}`}
        </Text>
      ))}
    </Pressable>
  );
}

/** Every page and setting, in its groups. */
export function MenuGroups() {
  return MENU.map((group) => (
    <View key={group.title}>
      <SectionTitle title={group.title} />
      {group.items.map((item) => (
        <MenuRow key={item.id} item={item} />
      ))}
    </View>
  ));
}

/** What the box finds, best first; when that is nothing, the way on to Search with the words. */
export function MenuResults({ typed }: { typed: string }) {
  const results = searchMenu(typed);
  const count = results.length;
  // biome-ignore lint/correctness/useExhaustiveDependencies: said again for each new text.
  useEffect(() => {
    const spoken =
      count === 0
        ? 'Nothing in the menu matches'
        : `${count} ${count === 1 ? 'result' : 'results'}`;
    const timer = setTimeout(
      () => AccessibilityInfo.announceForAccessibility(spoken),
      SPEAK_PAUSE_MS,
    );
    return () => clearTimeout(timer);
  }, [typed, count]);

  if (count > 0) {
    return results.map(({ item, settings }) => (
      <MenuRow key={item.id} item={item} settings={settings} />
    ));
  }
  return (
    <View>
      <Text className="p-4 text-sm text-inkMuted">Nothing in the menu matches.</Text>
      <Pressable
        accessibilityRole="button"
        className="border-y border-line bg-surfaceRaised p-4"
        onPress={() => {
          useSearchState.getState().setText(typed);
          router.push('/search');
        }}
      >
        <Text className="text-base text-accent">{`Search your entries for "${typed}"`}</Text>
      </Pressable>
    </View>
  );
}
