import { isValidTimeZone, systemTimeZone } from '@avchetan/shared';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { useSetTimeZone, useTimeZoneChoice } from '../../src/queries/time-zone';
import { knownTimeZones } from '../../src/time-zones';
import { Failure, Field } from '../../src/ui/parts';

/** More → Time zone (docs/user-guide/capture-on-android.md#time-zone): per phone, not synced. */
export default function TimeZoneScreen() {
  const choice = useTimeZoneChoice();
  const change = useSetTimeZone();
  const [search, setSearch] = useState('');
  const zones = useMemo(() => knownTimeZones(), []);

  const typed = search.trim();
  const words = typed.toLowerCase().replace(/\s+/g, '_');
  const shown = zones.filter((zone) => zone.toLowerCase().includes(words));
  // A real zone that isn't in the short list can still be chosen by its full name.
  if (isValidTimeZone(typed) && !shown.includes(typed)) shown.unshift(typed);
  const current = choice.data ?? null;
  const rows: { zone: string | null; label: string }[] = [
    ...(typed === '' ? [{ zone: null, label: `Use the phone's (${systemTimeZone()})` }] : []),
    ...shown.map((zone) => ({ zone, label: zone.replace(/_/g, ' ') })),
  ];

  return (
    <View className="flex-1 bg-surface">
      <View className="gap-3 p-4">
        <Text className="text-sm text-inkMuted">
          Decides which day an entry belongs to, what "today" and "tomorrow" mean, and when the
          brief and reminders come. Only this phone; the PC has its own.
        </Text>
        <Field label="Find a zone (a city, like Kolkata)" value={search} onChangeText={setSearch} />
        <Failure error={change.error ?? choice.error} />
      </View>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.zone ?? 'phone'}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={
          <Text className="px-4 text-sm text-inkMuted">
            No zone matches. Try a big city near you, or the full name like Asia/Kolkata.
          </Text>
        }
        renderItem={({ item }) => {
          const selected = item.zone === current;
          return (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled: change.isPending }}
              accessibilityLabel={item.label}
              disabled={!choice.isSuccess || change.isPending}
              className="flex-row items-center justify-between border-b border-line px-4 py-3"
              onPress={() => change.mutate(item.zone)}
            >
              <Text className="text-base text-ink">{item.label}</Text>
              {selected ? <Text className="text-sm text-accent">Chosen</Text> : null}
            </Pressable>
          );
        }}
      />
    </View>
  );
}
