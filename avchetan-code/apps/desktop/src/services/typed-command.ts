import {
  type CommandAliases,
  type CommandPlan,
  type CommandSuggestion,
  findTaught,
  type ParsedCommand,
  type PlannedRun,
  parseCommand,
  rankSuggestions,
  type UsageCommand,
  usedCommand,
} from '@avchetan/core';
import type { Recipe, Task } from '@avchetan/db/sqlite';
import { type CommandDeps, planCommand } from './commands';

/** What the capture box knows when it reads a `/command`. */
export type CommandContext = {
  deps: CommandDeps;
  aliases: CommandAliases;
  openTasks: readonly Task[];
  recipes: readonly Recipe[];
  /** The app lock hides what was written before. */
  locked: boolean;
};

export type TypedCommand = {
  parsed: ParsedCommand;
  /** The word names a command the user taught. */
  taught: boolean;
  plan: CommandPlan;
  /** The commands that fit a name still being typed, best first. */
  suggestions: CommandSuggestion[];
};

/** The typed text as a command: what Enter does and what to list. Null when it isn't one. */
export function readTyped(draft: string, context: CommandContext): TypedCommand | null {
  const { deps, aliases, openTasks, recipes, locked } = context;
  const parsed = parseCommand(draft, aliases);
  if (!parsed) return null;
  const taught = findTaught(parsed, recipes) !== undefined;
  const plan = planCommand(deps, parsed, openTasks, recipes);
  const typingName = !parsed.command && !parsed.text && !taught;
  // Names the user made up can say something about them: not while the app is locked.
  const own = locked ? [] : recipes.filter((each) => each.kind === 'command' && each.enabled);
  const names = own.map((each) => each.name);
  const suggestions = typingName ? rankSuggestions(parsed.word, aliases, names) : [];
  return { parsed, taught, plan, suggestions };
}

/** What Enter runs for the typed command, and what it counts as in *What you use*. */
export function typedRun(
  typed: TypedCommand | null,
  choice: number,
): (PlannedRun & { used: UsageCommand }) | null {
  const run = typed && runnerOf(typed.plan, choice);
  return run ? { ...run, used: usedCommand(typed.parsed, typed.taught) } : null;
}

/** Where a plan's Enter leads: one thing to run, or none. */
export function runnerOf(plan: CommandPlan, choice: number): PlannedRun | null {
  if (plan.kind === 'run') return plan;
  if (plan.kind === 'choose') return plan.options[choice] ?? null;
  return null;
}
