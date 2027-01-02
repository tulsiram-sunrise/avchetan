import type { UsagePage } from '@avchetan/core';
import { useIsFocused } from 'expo-router';
import type { ReactNode } from 'react';
import { useState } from 'react';
import { View } from 'react-native';
import { usePageCount } from './page-counts';
import { Chip } from './parts';

/** A tab that holds several pages (Plan, Insights): their names as chips, the chosen one below. */
export function Segments(props: {
  pages: readonly { title: string; page: () => ReactNode; counts: UsagePage }[];
}) {
  const [shown, setShown] = useState(0);
  usePageCount(useIsFocused() ? (props.pages[shown]?.counts ?? null) : null);
  const Page = props.pages[shown]?.page ?? (() => null);
  return (
    <View className="flex-1 bg-surface">
      <View accessibilityRole="tablist" className="flex-row gap-2 px-4 py-2">
        {props.pages.map((page, i) => (
          <Chip
            key={page.title}
            label={page.title}
            menu={false}
            tab
            active={i === shown}
            onPress={() => setShown(i)}
          />
        ))}
      </View>
      <View className="flex-1">
        <Page />
      </View>
    </View>
  );
}
