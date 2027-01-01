import { MAX_PLAN_CHARS } from '@avchetan/shared';
import type { CommandPlan } from './handlers';

/**
 * `/plan`, on both apps: the words are read on the page *Plan my day*, to check there, so running
 * it saves nothing.
 */
export function planDayCommand(
  openPlan: (words: string) => Promise<void>,
  words: string,
): CommandPlan {
  if (words.length > MAX_PLAN_CHARS) {
    const message = `Say it in ${MAX_PLAN_CHARS} characters or fewer`;
    return { kind: 'error', code: 'plan_nothing_found', message };
  }
  return {
    kind: 'run',
    label: words ? 'Make a plan from this, then check it before it is saved' : 'Open Plan my day',
    async run() {
      await openPlan(words);
      return { message: 'Opened Plan my day', undo: null };
    },
  };
}
