import type { Task } from '@avchetan/db/sqlite';
import { formatLocalDate } from '@avchetan/shared';
import { useState } from 'react';
import { View } from 'react-native';
import { CheckRow } from './check-row';
import { SectionTitle, ShowMore } from './parts';
import { Text } from './text';

const PAGE = 8;

/** Open tasks that are overdue or due by the day, to tick; none is added by itself. */
export function PlanOffers(props: {
  day: string;
  offers: readonly { task: Task; ticked: boolean }[];
  onTick: (task: Task, ticked: boolean) => void;
}) {
  const [shown, setShown] = useState(PAGE);
  if (props.offers.length === 0) return null;
  return (
    <View>
      <SectionTitle title="Due by then: tick what goes in the plan" />
      {props.offers.slice(0, shown).map(({ task, ticked }) => (
        <View key={task.id} className="flex-row px-4 py-2">
          <CheckRow
            label={task.title}
            checked={ticked}
            onToggle={(next) => props.onTick(task, next)}
          >
            {task.dueDate && task.dueDate < props.day ? (
              <Text className="text-xs text-danger">
                due {formatLocalDate(task.dueDate, { day: 'numeric', month: 'short' })}
              </Text>
            ) : null}
          </CheckRow>
        </View>
      ))}
      <ShowMore
        shown={shown}
        total={props.offers.length}
        onMore={() => setShown((n) => n + PAGE)}
      />
    </View>
  );
}
