import type { Task } from '@avchetan/db/sqlite';
import { moveDates } from '@avchetan/shared';
import { useRef } from 'react';
import {
  type SwipeableMethods,
  SwipeDirection,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import { useToday } from '../queries/days';
import { useMoveTask, useSetTaskDone } from '../queries/writes';
import { useUndo } from './undo-bar';

/**
 * Swipe right: done. Swipe left: move to tomorrow. Each shows an undo message
 * (product/tasks-routines-reminders.md §1). Screen readers get the same as actions.
 */
export function useTaskSwipes(task: Task) {
  const swipeable = useRef<SwipeableMethods>(null);
  const today = useToday();
  const setDone = useSetTaskDone();
  const move = useMoveTask();
  const undo = useUndo();
  const { tomorrow } = moveDates(today);

  const markDone = () =>
    setDone.mutate(
      { id: task.id, done: true },
      {
        onSuccess: () =>
          undo.offer({
            message: 'Task done.',
            undo: () => setDone.mutateAsync({ id: task.id, done: false }),
          }),
      },
    );
  const moveToTomorrow = () => {
    const before = task.dueDate;
    move.mutate(
      { id: task.id, dueDate: tomorrow },
      {
        onSuccess: () =>
          undo.offer({
            message: 'Moved to tomorrow.',
            undo: () => move.mutateAsync({ id: task.id, dueDate: before }),
          }),
      },
    );
  };

  return {
    swipeable,
    error: setDone.error ?? move.error,
    onOpen: (direction: SwipeDirection) => {
      swipeable.current?.close();
      if (direction === SwipeDirection.RIGHT) markDone();
      else moveToTomorrow();
    },
    accessibilityActions: [
      { name: 'done', label: 'Mark done' },
      { name: 'tomorrow', label: 'Move to tomorrow' },
    ],
    onAccessibilityAction: (name: string) => {
      if (name === 'done') markDone();
      if (name === 'tomorrow') moveToTomorrow();
    },
  };
}
