/**
 * Commands for the capture box's `/` mode (docs/product/command-mode.md). The registry is the
 * single list: the dock's suggestions and the AI prompt are built from it. Handlers for done,
 * find, brief, sync and undo are shared (handlers.ts); each app handles settings, lock, unlock. Every command takes free text after its name (possibly empty).
 */
export const COMMANDS = {
  done: {
    usage: '/done <words>',
    help: 'Mark the open task that best matches the words as done',
    takesText: true,
  },
  find: {
    usage: '/find <words>',
    help: 'Find entries with these words; Enter opens Search',
    takesText: true,
  },
  brief: {
    usage: '/brief',
    help: "Make today's daily brief now",
    takesText: false,
  },
  sync: {
    usage: '/sync',
    help: 'Sync with your hub or server now',
    takesText: false,
  },
  undo: {
    usage: '/undo',
    help: 'Undo the last entry saved here, or the last command that changed something',
    takesText: false,
  },
  settings: {
    usage: '/settings <tab>',
    help: 'Open Settings, or one tab: ai, capture, voice, brief, privacy, hub, data, general',
    takesText: true,
  },
  lock: {
    usage: '/lock',
    help: 'Lock Avchetan now (app lock)',
    takesText: false,
  },
  unlock: {
    usage: '/unlock',
    help: 'Unlock Avchetan with Windows Hello',
    takesText: false,
  },
  // Commands that only open a page (new-look.md §3): an AI reading of one runs at once.
  open: {
    usage: '/open <page>',
    help: 'Open a page or a Settings tab by name: today, tasks, trends, settings appearance…',
    takesText: true,
    opens: true,
  },
  today: { usage: '/today', help: 'Open Today', takesText: false, opens: true },
  tasks: { usage: '/tasks', help: 'Open Tasks', takesText: false, opens: true },
  people: { usage: '/people', help: 'Open People', takesText: false, opens: true },
  search: {
    usage: '/search <words>',
    help: 'Open Search, with words to look for',
    takesText: true,
    opens: true,
  },
  trends: { usage: '/trends', help: 'Open Trends', takesText: false, opens: true },
  teach: {
    usage: '/teach <what you want>',
    help: 'Teach Avchetan a command or shortcut of your own',
    takesText: true,
    opens: true,
  },
  plan: {
    usage: '/plan <what you have to do and when you are free>',
    help: 'Plan your day: check it on its page before it is saved',
    takesText: true,
    opens: true,
  },
} as const;

/** Names that mean a command without being learned: `/days`, the old name of Today. */
export const BUILT_IN_ALIASES: Readonly<Record<string, CommandName>> = { days: 'today' };

/** A command that only opens a page: it writes nothing, so an AI reading of it needs no second Enter. */
export function opensPage(name: CommandName): boolean {
  return 'opens' in COMMANDS[name];
}

/** Commands that work while the app is locked: they show nothing written before (app-lock.md). */
export const LOCK_FREE_COMMANDS: ReadonlySet<CommandName> = new Set(['lock', 'unlock', 'settings']);

export type CommandName = keyof typeof COMMANDS;
export const COMMAND_NAMES = Object.keys(COMMANDS) as [CommandName, ...CommandName[]];

/**
 * What the AI may read an unknown `/text` as. Not `teach` or `plan`: they take the whole text,
 * which a reading would shorten, and its first word must not be learned as another name for them.
 */
export type ReadableCommand = Exclude<CommandName, 'teach' | 'plan'>;
export const READABLE_COMMANDS = COMMAND_NAMES.filter(
  (name) => name !== 'teach' && name !== 'plan',
) as [ReadableCommand, ...ReadableCommand[]];

export function isCommandName(word: string): word is CommandName {
  return Object.hasOwn(COMMANDS, word);
}
