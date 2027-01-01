import { LIST_PAGE, type PersonSummary } from '@avchetan/db/sqlite';
import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, View } from 'react-native';
import { useToday } from '../../src/queries/days';
import {
  useDismissPair,
  useDuplicateSuggestions,
  useEntriesToRecheck,
  useMergePerson,
  usePeople,
  useRecheckPromises,
} from '../../src/queries/people';
import { usePalette } from '../../src/theme/theme';
import { AskFirst, Button, Failure, ShowMore } from '../../src/ui/parts';
import { shortDay } from '../../src/ui/task-promises';
import { Text, TextInput } from '../../src/ui/text';

function summaryLine(row: PersonSummary, today: string): string {
  const parts: string[] = [];
  if (row.youOwe > 0) parts.push(`You owe ${row.youOwe}`);
  if (row.waitingOn > 0) parts.push(`Waiting on ${row.waitingOn}`);
  if (row.overdue > 0) parts.push(`${row.overdue} overdue`);
  const seen = row.lastSeen ?? row.lastMentioned;
  if (seen) parts.push(`${row.lastSeen ? 'last seen' : 'last mentioned'} ${shortDay(seen, today)}`);
  return parts.join(' · ');
}

/** More → People (docs/product/people-and-promises.md). */
export default function PeopleScreen() {
  const palette = usePalette();
  const today = useToday();
  const people = usePeople();
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(LIST_PAGE);
  const needle = search.trim().toLowerCase();
  const rows = (people.data ?? []).filter((row) =>
    [row.entity.name, ...row.entity.aliases].some((name) => name.toLowerCase().includes(needle)),
  );

  return (
    <View className="flex-1 bg-surface">
      <FlatList
        data={rows.slice(0, limit)}
        ListFooterComponent={
          <ShowMore
            shown={Math.min(limit, rows.length)}
            total={rows.length}
            onMore={() => setLimit((n) => n + LIST_PAGE)}
          />
        }
        keyExtractor={(row) => row.entity.id}
        keyboardShouldPersistTaps="handled"
        contentContainerClassName="pb-8"
        ListHeaderComponent={
          <View className="gap-3 p-4">
            <TextInput
              accessibilityLabel="Search people"
              placeholder="Search people…"
              placeholderTextColor={palette.inkMuted}
              className="rounded-lg border border-line bg-surfaceRaised px-3 py-2 text-sm text-ink"
              value={search}
              onChangeText={setSearch}
            />
            {needle ? null : <Suggestions />}
            {needle ? null : <Recheck />}
          </View>
        }
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            className="border-b border-line bg-surfaceRaised px-4 py-3"
            onPress={() => router.push(`/people/${item.entity.id}`)}
          >
            <Text className="text-base text-ink">
              {item.onlyPrivate ? '🔒 ' : ''}
              {item.entity.name}
            </Text>
            <Text className={`text-xs ${item.overdue > 0 ? 'text-danger' : 'text-inkMuted'}`}>
              {summaryLine(item, today)}
            </Text>
          </Pressable>
        )}
        ListEmptyComponent={
          people.isSuccess && !needle ? (
            <Text className="p-6 text-center text-sm text-inkMuted">
              No people yet. Name someone in an entry, like "lunch with Priya, need to send her the
              photos", and they show up here with what you promised.
            </Text>
          ) : undefined
        }
      />
    </View>
  );
}

function Recheck() {
  const toRecheck = useEntriesToRecheck();
  const recheck = useRecheckPromises();
  const count = toRecheck.data?.length ?? 0;
  if (count === 0 && !recheck.isSuccess) return null;
  return (
    <View className="gap-2 rounded-lg border border-line p-3">
      {recheck.isSuccess ? (
        <Text className="text-sm text-inkMuted">
          Looking for promises in older entries. They are organized again in the background.
        </Text>
      ) : (
        <>
          <Text className="text-sm text-ink">
            {count === 1 ? '1 older entry' : `${count} older entries`} name someone and have a task.
            Organize them again to find promises?
          </Text>
          <Text className="text-xs text-inkMuted">
            Uses your AI for each one. Private entries wait for a local AI, and tasks you edited
            stay as they are.
          </Text>
          <View className="flex-row">
            <Button
              label="Look for promises"
              disabled={recheck.isPending}
              onPress={() => recheck.mutate(undefined)}
            />
          </View>
        </>
      )}
      <Failure error={recheck.error} />
    </View>
  );
}

function Suggestions() {
  const suggestions = useDuplicateSuggestions();
  const merge = useMergePerson();
  const dismiss = useDismissPair();
  if (suggestions.length === 0) return null;
  return (
    <View className="gap-2">
      {suggestions.slice(0, 3).map(({ a, b }) => (
        <View key={`${a.id}-${b.id}`} className="gap-2 rounded-lg border border-line p-3">
          <Text className="text-sm text-ink">
            Same person? {a.name} / {b.name}
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <AskFirst
              button={`Merge into ${b.name}…`}
              question={`Merge ${a.name} into ${b.name}? Everything moves there, and this can't be undone.`}
              action="Merge"
              disabled={merge.isPending}
              onConfirm={() => merge.mutate({ id: a.id, intoId: b.id })}
            />
            <Button
              label="No"
              disabled={dismiss.isPending}
              onPress={() => dismiss.mutate({ a: a.id, b: b.id })}
            />
          </View>
        </View>
      ))}
      <Failure error={merge.error ?? dismiss.error} />
    </View>
  );
}
