import { type AppPlatformName, PAGES } from '../commands/pages';
import type { ParsedCommand } from '../commands/parse';
import { COMMAND_NAMES, type CommandName } from '../commands/registry';

/**
 * Everything *What you use* can count (docs/product/simpler-v0.13.0.md §9): pages and commands
 * from these lists, never a word, title or app. A command you taught counts as `taught`, without
 * its name. A stored name is never changed, so the counts survive an update that renames a page.
 */

/** Pages `/open` doesn't list. */
const OTHER_PAGES = [
  { id: 'plan-day', name: 'Plan my day', on: ['pc', 'phone'] },
  { id: 'ask', name: 'Ask', on: ['phone'] },
] as const;

const USAGE_PAGES = [...PAGES, ...OTHER_PAGES];
export type UsagePage = (typeof USAGE_PAGES)[number]['id'];
export type UsageCommand = CommandName | 'taught';
export type UsageName = `page:${UsagePage}` | `command:${UsageCommand}`;

export type UsageLabel = { name: UsageName; label: string };

/** The pages one app has, in menu order. */
export function usagePages(platform: AppPlatformName): UsageLabel[] {
  return USAGE_PAGES.filter(({ on }) => (on as readonly AppPlatformName[]).includes(platform)).map(
    ({ id, name }) => ({ name: `page:${id}`, label: name }),
  );
}

/** The given commands, then the ones you taught as one. */
export function usageCommands(commands: readonly CommandName[] = COMMAND_NAMES): UsageLabel[] {
  return [
    ...commands.map((name): UsageLabel => ({ name: `command:${name}`, label: `/${name}` })),
    { name: 'command:taught', label: 'Your own commands' },
  ];
}

/** What a typed command counts as. Words that only name a page (`/setting theme`) are `/open`. */
export function usedCommand(parsed: ParsedCommand, taught: boolean): UsageCommand {
  return taught ? 'taught' : (parsed.command ?? 'open');
}
