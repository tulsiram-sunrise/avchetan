import type { RecipeStep } from '@avchetan/shared';
import { quote } from '../handlers';
import { dueWords } from './days';
import { showTitle } from './show';

/** The kinds of step, in the order the form lists them (docs/product/teach-avchetan.md §1). */
export const STEP_CHOICES: readonly { do: RecipeStep['do']; label: string }[] = [
  { do: 'log', label: 'Log an entry' },
  { do: 'add_task', label: 'Add a task' },
  { do: 'done', label: 'Mark a task done' },
  { do: 'show', label: 'Show a list' },
  { do: 'brief', label: 'Make today’s brief' },
  { do: 'sync', label: 'Sync now' },
  { do: 'find', label: 'Open Search with words' },
  { do: 'open', label: 'Open a page' },
  { do: 'lock', label: 'Lock Avchetan' },
];

/** One step in plain words. `pageName` gives a page's name in this app. */
export function stepText(step: RecipeStep, pageName: (page: string) => string = (id) => id) {
  switch (step.do) {
    case 'log':
      return `Log ${quote(step.text)}`;
    case 'add_task':
      return `Add task ${quote(step.title)}${step.due ? `, due ${dueWords(step.due)}` : ''}`;
    case 'done':
      return `Mark the task matching ${quote(step.words)} done`;
    case 'show':
      return `Show ${showTitle(step).toLowerCase()}`;
    case 'find':
      return `Search for ${quote(step.words)}`;
    case 'open':
      return `Open ${pageName(step.page)}`;
    case 'brief':
      return 'Make today’s brief';
    case 'sync':
      return 'Sync now';
    case 'lock':
      return 'Lock Avchetan';
  }
}
