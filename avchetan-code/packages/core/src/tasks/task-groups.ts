import type { TaskGroup } from '@avchetan/db/sqlite';

/** The Tasks page's group headings, the same on the PC and the phone. */
export const TASK_GROUP_TITLES: Record<TaskGroup, string> = {
  overdue: 'Overdue',
  today: 'Today',
  upcoming: 'Coming up',
  undated: 'No date',
  waiting: 'Waiting on others',
  done: 'Done or cancelled',
};
