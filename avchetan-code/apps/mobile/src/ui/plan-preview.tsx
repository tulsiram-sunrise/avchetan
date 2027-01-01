import {
  canMove,
  changeItem,
  type DraftDayView,
  type DraftItem,
  durationText,
  guessText,
  moveItem,
  type PlanDraft,
  type PlanSource,
  planSpan,
  removeItem,
  type TimetableRow,
} from '@avchetan/core';
import { Pressable, View } from 'react-native';
import { SectionTitle } from './parts';
import { PlanItemEditor } from './plan-item-editor';
import { PlanUnplaced } from './plan-unplaced';
import { Text } from './text';

/** One day of the draft as it would be saved: every change places the rest again. */
export function PlanPreview(props: {
  draft: PlanDraft;
  source: PlanSource;
  nows: readonly number[];
  index: number;
  view: DraftDayView;
  /** Which day it is, when the plan has several. */
  name?: string | undefined;
  editing: string | null;
  onEditing: (key: string | null) => void;
  onDraft: (next: PlanDraft) => void;
}) {
  const { draft, source, nows, index, view, onDraft, onEditing } = props;
  const { day, rows, placed, unplaced } = view;
  return (
    <View>
      <SectionTitle title={props.name ? `The plan: ${props.name}` : 'The plan'} />
      {rows.some(({ kind }) => kind === 'item') ? (
        rows.map((row) => {
          if (row.kind === 'routine') {
            return (
              <View key={`${row.routineId}-${row.from}`} className="flex-row gap-3 px-4 py-2">
                <Text font="numbers" className="w-28 text-sm text-inkMuted">
                  {planSpan(row)}
                </Text>
                <Text className="flex-1 text-sm text-inkMuted">{row.title} · routine</Text>
              </View>
            );
          }
          const { item } = row;
          if (props.editing !== item.key || item.done) {
            return <PreviewRow key={item.key} row={row} onPress={() => onEditing(item.key)} />;
          }
          return (
            <PlanItemEditor
              key={item.key}
              item={item}
              from={row.from}
              freeHours={day.freeHours}
              canUp={canMove(placed, item.key, -1)}
              canDown={canMove(placed, item.key, 1)}
              onMove={(by) => onDraft(moveItem(draft, source, nows, index, item.key, by))}
              onChange={(change) => onDraft(changeItem(draft, item.key, change))}
              onRemove={() => {
                onEditing(null);
                onDraft(removeItem(draft, item.key));
              }}
              onClose={() => onEditing(null)}
            />
          );
        })
      ) : (
        <Text className="px-4 text-sm text-inkMuted">
          {unplaced.length > 0
            ? 'Nothing fits in the free hours.'
            : 'Nothing yet. Add what you want to do, or tick a task.'}
        </Text>
      )}
      <PlanUnplaced
        day={day.date}
        items={unplaced}
        editing={props.editing}
        onEditing={onEditing}
        onChange={(key, change) => onDraft(changeItem(draft, key, change))}
        onRemove={(key) => onDraft(removeItem(draft, key))}
      />
    </View>
  );
}

/** What saving makes of an item. */
function kindText(item: DraftItem): string | null {
  if (item.taskId !== null) return 'your task';
  if (item.itemId !== null) return null;
  return item.kind === 'work' ? 'new task' : 'only in the plan';
}

function PreviewRow(props: {
  row: Extract<TimetableRow<DraftItem>, { kind: 'item' }>;
  onPress: () => void;
}) {
  const { item, overlaps } = props.row;
  const details = [durationText(item.length.lengthMin), guessText(item), kindText(item)];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={item.done ? undefined : 'Opens it to change it'}
      disabled={item.done}
      className="flex-row gap-3 px-4 py-2"
      onPress={props.onPress}
    >
      <Text font="numbers" className="w-28 pt-0.5 text-sm text-inkMuted">
        {planSpan(props.row)}
      </Text>
      <View className="flex-1">
        <Text className={`text-base ${item.done ? 'text-inkMuted line-through' : 'text-ink'}`}>
          {item.title}
        </Text>
        <Text className="text-xs text-inkMuted">
          {item.done ? 'done' : details.filter((each) => each !== null).join(' · ')}
        </Text>
        {overlaps ? (
          <Text className="text-xs text-warn">Overlaps something else at that time.</Text>
        ) : null}
      </View>
      {item.done ? null : <Text className="text-sm text-accent">Change</Text>}
    </Pressable>
  );
}
