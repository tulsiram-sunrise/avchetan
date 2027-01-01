import { exerciseLines, metricsText } from '@avchetan/core';
import type { Activity } from '@avchetan/db/sqlite';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useActiveCategories } from '../queries/corrections';
import { useCategoryNames } from '../queries/entries';
import { deleteActivityNow, useEditActivity } from '../queries/writes';
import { useServices } from '../services-context';
import { MetricsEditor } from './metrics-editor';
import { Button, Failure, Field } from './parts';
import { Text } from './text';
import { useUndo } from './undo-bar';

/** Title and category: a fix here also teaches the AI (product/correction-feedback.md). */
function ActivityEditor({ activity, onClose }: { activity: Activity; onClose: () => void }) {
  const [title, setTitle] = useState(activity.title);
  const [categoryId, setCategoryId] = useState(activity.categoryId);
  const categories = useActiveCategories();
  const edit = useEditActivity();
  const choices = categories.data ?? [];
  // A merged or archived category isn't offered, but stays chosen until another is picked.
  const changed = title.trim() !== activity.title || categoryId !== activity.categoryId;

  return (
    <View className="gap-3 pt-2">
      <Field
        label="Activity"
        value={title}
        onChangeText={setTitle}
        autoCapitalize="sentences"
        autoCorrect
      />
      <Text className="text-sm text-ink">Category</Text>
      <View className="flex-row flex-wrap gap-2">
        {choices.map((category) => {
          const selected = category.id === categoryId;
          return (
            <Pressable
              key={category.id}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => setCategoryId(category.id)}
              className={`rounded-full px-3 py-1.5 ${selected ? 'bg-accent' : 'border border-line'}`}
            >
              <Text className={`text-sm ${selected ? 'text-onAccent' : 'text-ink'}`}>
                {category.name}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button
          primary
          label="Save"
          disabled={!title.trim() || !changed || edit.isPending}
          onPress={() =>
            edit.mutate(
              { id: activity.id, title: title.trim(), categoryId },
              { onSuccess: onClose },
            )
          }
        />
        <Button label="Cancel" onPress={onClose} />
      </View>
      <Failure error={edit.error} />
    </View>
  );
}

/** One activity of an entry, with its edits and delete. */
export function ActivityItem({ activity }: { activity: Activity }) {
  const names = useCategoryNames();
  const services = useServices();
  const undo = useUndo();
  const [editing, setEditing] = useState(false);
  const [editingNumbers, setEditingNumbers] = useState(false);
  const metrics = metricsText(activity.metrics);
  // Deleted, and waiting for Undo.
  if (undo.isHidden(activity.id)) return null;

  return (
    <View className="gap-0.5 border-b border-line py-2">
      <Text className="text-sm text-ink">{activity.title}</Text>
      <Text className="text-xs text-inkMuted">{names.data?.get(activity.categoryId) ?? '…'}</Text>
      {editingNumbers ? (
        <MetricsEditor activity={activity} onClose={() => setEditingNumbers(false)} />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityHint="Change, add or remove its numbers"
          hitSlop={6}
          onPress={() => setEditingNumbers(true)}
        >
          <Text className={`text-xs ${metrics ? 'text-inkMuted' : 'text-accent'}`}>
            {metrics ? `${metrics}  ✎` : '+ Add numbers'}
          </Text>
        </Pressable>
      )}
      {exerciseLines(activity.metrics).map((line) => (
        <Text key={line} className="text-xs text-inkMuted">
          {line}
        </Text>
      ))}
      {editing ? (
        <ActivityEditor activity={activity} onClose={() => setEditing(false)} />
      ) : (
        <View className="flex-row gap-2 pt-1">
          <Button label="Edit" onPress={() => setEditing(true)} />
          <Button
            danger="plain"
            label="Delete"
            onPress={() =>
              undo.offer({
                key: activity.id,
                message: 'Activity deleted.',
                commit: () => deleteActivityNow(services, activity.id),
              })
            }
          />
        </View>
      )}
    </View>
  );
}
