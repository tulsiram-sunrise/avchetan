import {
  type CommandName,
  type CommandPlan,
  type OpenDeps,
  type ParsedCommand,
  planOpen,
  planPage,
  planPageWords,
  planSharedCommand,
  rankCommands,
  type SharedCommandDeps,
} from '@avchetan/core';
import type { Task } from '@avchetan/db/sqlite';

/**
 * The commands the phone's capture box runs (§14 of tasks-routines-reminders.md), and `/open`
 * with the short commands for pages (new-look.md §3).
 */
export const PHONE_COMMANDS = [
  'done',
  'undo',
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

const PHONE_LIST = 'On the phone: /done and words from a task, /undo, or /open and a page';

/** Phone commands that fit what's typed after `/`, best first. */
export function phoneSuggestions(word: string): PhoneCommand[] {
  return rankCommands(word).filter(isPhoneCommand);
}

/** What the phone's command line does: core's shared handlers for the phone's commands. */
export function planPhoneCommand(
  deps: SharedCommandDeps,
  open: OpenDeps,
  parsed: ParsedCommand,
  openTasks: readonly Task[],
): CommandPlan {
  const { command, text } = parsed;
  if (command === 'open') return planOpen(open, text);
  if (command === 'done' || command === 'undo') {
    return planSharedCommand(deps, command, text, openTasks);
  }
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
  if (phoneSuggestions(parsed.word).length > 0) return { kind: 'hint', text: 'Tap a command' };
  if (page) return page;
  // The PC asks the AI to read an unknown command; the phone keeps to its own (§14).
  return { kind: 'error', code: 'command_no_match', message: `Not a command. ${PHONE_LIST}` };
}
