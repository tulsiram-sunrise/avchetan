import type { Task } from '@avchetan/db/sqlite';
import { addDays } from '@avchetan/shared';
import { useEffect } from 'react';
import { setWidgetToday } from '../../modules/widget-look';
import { useAppLock } from '../services/app-lock';
import { appTimeZone } from '../services/time-zone';
import { widgetToday } from '../services/widget-today';
import { useDayEntries, useDayTasks, useToday } from './days';

const stillDue = (tasks: { due: readonly Task[] } | undefined) =>
  tasks?.due.filter((task) => !task.completedAt).length ?? 0;

/**
 * Keeps the home-screen widget's line (*6 entries · 1 task still due*) up to date while the app
 * runs: a capture, a sync or a new day changes these queries, and the widget draws again. With
 * the app lock on, the widget shows the date alone (docs/product/android-widget.md).
 */
export function useWidgetToday(): void {
  const today = useToday();
  const entries = useDayEntries(today);
  const tasks = useDayTasks(today, today);
  const next = useDayTasks(addDays(today, 1), today);
  const lockOn = useAppLock((state) => state.settings.enabled);
  const zone = appTimeZone();
  const ready = entries.isSuccess && tasks.isSuccess && next.isSuccess;
  const entryCount = entries.data?.length ?? 0;
  const dueToday = stillDue(tasks.data);
  const dueNext = stillDue(next.data);
  useEffect(() => {
    if (lockOn) setWidgetToday(null);
    else if (ready) {
      setWidgetToday(
        widgetToday({
          today,
          zone,
          entries: entryCount,
          stillDue: dueToday,
          stillDueNext: dueNext,
        }),
      );
    }
  }, [lockOn, ready, today, zone, entryCount, dueToday, dueNext]);
}
