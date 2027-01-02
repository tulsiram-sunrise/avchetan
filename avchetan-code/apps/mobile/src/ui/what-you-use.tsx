import type { UsageSection } from '@avchetan/core';
import { useState } from 'react';
import { Pressable, Switch, View } from 'react-native';
import {
  useClearUsage,
  useSetUsageCounting,
  useUsageCounting,
  useWhatYouUse,
} from '../queries/usage';
import { Panel } from './panel';
import { AskFirst, Failure } from './parts';
import { Text } from './text';

/** More → About → **What you use** (docs/product/simpler-v0.13.0.md §9). */
export function WhatYouUse() {
  const [open, setOpen] = useState(false);
  return (
    <View className="gap-3">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="What you use"
        accessibilityState={{ expanded: open }}
        className="self-start rounded-lg border border-line px-4 py-2.5"
        onPress={() => setOpen(!open)}
      >
        <Text className="text-sm font-medium text-ink">What you use</Text>
      </Pressable>
      {open ? <UsagePanel /> : null}
    </View>
  );
}

function UsagePanel() {
  const shown = useWhatYouUse();
  const clear = useClearUsage();
  return (
    <Panel style={{ gap: 16 }}>
      <Text className="text-sm text-inkMuted">
        The last 30 days on this phone. These counts stay here: they are never synced, sent or
        exported.
      </Text>
      {shown.data?.map((section) => (
        <UsageTable key={section.title} section={section} />
      ))}
      <CountSwitch />
      <View className="flex-row">
        <AskFirst
          button="Clear"
          question="Forget the pages and commands counted on this phone? Your entries stay."
          action="Clear the counts"
          disabled={clear.isPending}
          onConfirm={() => clear.mutate()}
        />
      </View>
      <Failure error={shown.error ?? clear.error} />
    </Panel>
  );
}

function UsageTable({ section }: { section: UsageSection }) {
  const { title, rows, unused } = section;
  return (
    <View className="gap-1">
      <Text accessibilityRole="header" className="text-sm font-medium text-ink">
        {title}
      </Text>
      {rows.map(({ label, count }) => (
        <View key={label} accessible className="flex-row justify-between">
          <Text className="text-sm text-ink">{label}</Text>
          <Text className="text-sm text-ink">{count}</Text>
        </View>
      ))}
      {unused.length > 0 ? (
        <Text className="text-sm text-inkMuted">Not used: {unused.join(', ')}</Text>
      ) : null}
    </View>
  );
}

function CountSwitch() {
  const setting = useUsageCounting();
  const change = useSetUsageCounting();
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-base text-ink">Count what I use</Text>
          <Text className="text-sm text-inkMuted">
            Counts the pages you open and the commands you use, by name only, and keeps them for 90
            days. Off, nothing more is counted.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Count what I use"
          value={(change.isPending ? change.variables : setting.data) ?? true}
          disabled={!setting.isSuccess || change.isPending}
          onValueChange={(on) => change.mutate(on)}
        />
      </View>
      <Failure error={change.error} />
    </View>
  );
}
