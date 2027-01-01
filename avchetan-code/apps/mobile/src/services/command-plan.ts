import {
  type CommandName,
  type CommandPlan,
  type CommandSuggestion,
  findTaught,
  type OpenDeps,
  type ParsedCommand,
  planDayCommand,
  planOpen,
  planPage,
  planPageWords,
  planSharedCommand,
  planTaught,
  rankSuggestions,
  type TaughtDeps,
} from '@avchetan/core';
import type { Recipe, Task } from '@avchetan/db/sqlite';

/**
 * The commands the phone's capture box runs (§14 of tasks-routines-reminders.md), and `/open`
 * with the short commands for pages (new-look.md §3).
 */
export const PHONE_COMMANDS = [
  'done',
  'undo',
  'plan',
  'open',
  'today',
  'tasks',
  'people',
  'search',
  'trends',
] as const satisfies readonly CommandName[];
type PhoneCommand = (typeof PHONE_COMMANDS)[number];

const isPhoneCommand = (name: CommandName): name is PhoneCommand =>
  (PHONE_COMMANDS as readonly string[]).includes(name);

const PHONE_LIST =
  'On the phone: /done and words from a task, /undo, /plan and what you have to do, or /open and a page';

/** Everything a command needs from the phone but the pages, which come beside it. */
export type PhoneCommandDeps = Omit<TaughtDeps, 'open'> & {
  /** Opens *Plan my day*, and has the AI read `words` when there are any. */
  openPlan: (words: string) => Promise<void>;
};

/** Phone commands that fit what's typed after `/`, with the ones you taught, best first. */
export function phoneSuggestions(
  word: string,
  recipes: readonly Recipe[] = [],
): CommandSuggestion[] {
  const own = recipes.filter((each) => each.kind === 'command' && each.enabled);
  const rows = rankSuggestions(
    word,
    {},
    own.map((each) => each.name),
  );
  return rows.filter((row) => row.taught || isPhoneCommand(row.name));
}

/**
 * What the phone's command line does: core's shared handlers for the phone's commands, and the
 * commands taught on the PC (docs/product/teach-avchetan.md §1).
 */
export function planPhoneCommand(
  deps: PhoneCommandDeps,
  open: OpenDeps,
  parsed: ParsedCommand,
  openTasks: readonly Task[],
  recipes: readonly Recipe[] = [],
): CommandPlan {
  const { command, text } = parsed;
  const taught = findTaught(parsed, recipes);
  if (taught) return planTaught({ ...deps, open }, taught, text, openTasks);
  if (command === 'open') return planOpen(open, text);
  if (command === 'done' || command === 'undo') {
    return planSharedCommand(deps, command, text, openTasks);
  }
  if (command === 'plan') return planDayCommand(deps.openPlan, text);
  if (command && isPhoneCommand(command)) return planPage(open, command, text);
  if (command) {
    return {
      kind: 'error',
      code: 'command_no_match',
      message: `/${command} is on the PC only for now. ${PHONE_LIST}`,
    };
  }
  if (!parsed.word) return { kind: 'hint', text: PHONE_LIST };
  // `/setting appearance`: words that name a page open it. A lone part of a word is still a
  // command being typed, so its chips come first.
  const page = planPageWords(open, parsed.input);
  if (page && parsed.text) return page;
  if (phoneSuggestions(parsed.word, recipes).length > 0)
    return { kind: 'hint', text: 'Tap a command' };
  if (page) return page;
  // The PC asks the AI to read an unknown command; the phone keeps to its own (§14).
  return { kind: 'error', code: 'command_no_match', message: `Not a command. ${PHONE_LIST}` };
}
