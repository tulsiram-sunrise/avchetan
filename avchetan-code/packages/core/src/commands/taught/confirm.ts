import type { PlannedRun } from '../handlers';

/**
 * What the first press showed, for a command with several changes. The second press runs only
 * this: another text, choice or step (a sync may finish a task meanwhile) asks again
 * (docs/product/teach-avchetan.md §1).
 */
export function confirmKey(draft: string, choice: number, { steps = [] }: PlannedRun): string {
  return JSON.stringify([draft.trim(), choice, steps.map((step) => step.text)]);
}
