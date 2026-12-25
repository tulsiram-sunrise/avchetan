import { router, Tabs } from 'expo-router';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  TAB_BARS,
  TAB_ICONS,
  TAB_NAMES,
  TAB_TITLES,
  type TabName,
} from '../../src/navigation/tab-bars';
import { useShownAppearance } from '../../src/queries/appearance';
import { usePalette, useTheme } from '../../src/theme/theme';
import { Icon } from '../../src/ui/icon';

/** The search icon at the top of Today and Tasks (finding-and-using-data.md §1). */
function SearchButton() {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Search"
      hitSlop={8}
      className="px-4"
      onPress={() => router.push('/search')}
    >
      <Icon name="search" size={22} color={palette.ink} />
    </Pressable>
  );
}

const tabIcon =
  (name: TabName) =>
  ({ color, size }: { color: unknown; size: number }) => (
    <Icon name={TAB_ICONS[name]} color={String(color)} size={size} />
  );

/** The ✎ tab: a round button that opens the capture sheet. */
function WriteButton() {
  const palette = usePalette();
  return (
    <View className="flex-1 items-center justify-center">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Add an entry"
        className="h-12 w-12 items-center justify-center rounded-full bg-accent"
        onPress={() => router.push('/capture')}
      >
        <Icon name="pen" size={22} color={palette.onAccent} />
      </Pressable>
    </View>
  );
}

const WITH_SEARCH: ReadonlySet<TabName> = new Set(['index', 'tasks']);

/**
 * The tab bar of the layout this phone shows (docs/product/new-look.md §1, Settings →
 * Appearance): every tab is declared, and the ones the bar leaves out are hidden.
 */
export default function TabsLayout() {
  const layout = useShownAppearance()?.layout ?? 'flat-sidebar';
  const bar = TAB_BARS[layout];
  const theme = useTheme();
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const floatingStyle = {
    marginHorizontal: 16,
    marginBottom: insets.bottom + 8,
    borderRadius: theme.shape.radius,
    borderTopWidth: 0,
    elevation: 6,
    shadowColor: palette.shadow,
    height: 64,
    paddingBottom: 8,
    paddingTop: 6,
  };
  return (
    <Tabs
      screenOptions={{
        tabBarStyle: bar.floating ? floatingStyle : undefined,
        tabBarActiveTintColor: palette.accent,
        tabBarInactiveTintColor: palette.inkMuted,
      }}
    >
      {TAB_NAMES.map((name) => {
        const shown = bar.tabs.includes(name);
        const title = name === 'more' ? bar.moreTitle : TAB_TITLES[name];
        return (
          <Tabs.Screen
            key={name}
            name={name}
            options={{
              title,
              ...(shown ? {} : { href: null }),
              tabBarIcon: tabIcon(name),
              ...(WITH_SEARCH.has(name) ? { headerRight: SearchButton } : {}),
              // Expo Router refuses a button on a hidden tab (`href: null`).
              ...(name === 'write' && shown
                ? { tabBarButton: WriteButton, tabBarLabel: () => null }
                : {}),
            }}
          />
        );
      })}
    </Tabs>
  );
}
