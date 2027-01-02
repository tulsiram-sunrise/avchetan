import {
  type CommandOutcome,
  type CommandReading,
  confirmKey,
  createUndoStack,
  loadCommandLearning,
  opensPage,
  readCommand,
  type UsageCommand,
  usedCommand,
} from '@avchetan/core';
import { createLogger, toAppError } from '@avchetan/shared';
import { useQuery } from '@tanstack/react-query';
import { type KeyboardEvent, useEffect, useMemo, useRef, useState } from 'react';
import { emitAppEvent } from '../native/events';
import { useOpenTasks, useRecipes } from '../queries/organize';
import { commandDeps, confirmReading, planFor } from '../services/commands';
import { type CommandContext, readTyped, runnerOf, typedRun } from '../services/typed-command';
import { useServices } from '../services-context';
import { isHidden, useLockStatus } from '../use-lock';
import { CommandPanel, type CommandReadingShown, type CommandResult } from './command-panel';

const log = createLogger('commands');

/** One stack for the dock's whole life: its webview is never reloaded. Saved entries join it too. */
export const undoStack = createUndoStack();

const UNDO_SHOWN_MS = 10_000;

type Reading = CommandReadingShown & { input: string; reading: CommandReading };

/**
 * Command mode for the capture box (docs/product/command-mode.md): what Enter will do, the AI
 * reading and its confirmation, and the result with Undo.
 */
export function useCommand(
  draft: string,
  setDraft: (text: string) => void,
  /** The suggestion picked with ↑/↓ (dock-keys.ts); none means the best, the first. */
  highlight: number | null,
) {
  const services = useServices();
  const { store } = services;
  const learning = useQuery({
    queryKey: ['settings', 'commands'],
    queryFn: () => loadCommandLearning(store),
  });
  const openTasks = useOpenTasks();
  const recipes = useRecipes();
  const deps = useMemo(() => commandDeps(services, undoStack), [services]);

  const [reading, setReading] = useState<Reading | null>(null);
  const [busy, setBusy] = useState<'reading' | 'running' | null>(null);
  const [result, setResult] = useState<CommandResult | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [choice, setChoice] = useState(0);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [undoVisible, setUndoVisible] = useState(false);
  // The text as it is now, for work that finishes after an await: the box may have changed.
  const current = useRef(draft);
  current.current = draft;

  const context: CommandContext = {
    deps,
    aliases: learning.data?.aliases ?? {},
    openTasks: openTasks.data ?? [],
    recipes: recipes.data ?? [],
    locked: isHidden(useLockStatus()),
  };
  const { aliases, openTasks: tasks, recipes: taughtRows, locked } = context;
  // biome-ignore lint/correctness/useExhaustiveDependencies: recomputed for each new text and list
  const typed = useMemo(
    () => readTyped(draft, context),
    [draft, tasks, aliases, taughtRows, locked, deps],
  );
  const planned = typedRun(typed, choice);
  const armed = planned !== null && confirming === confirmKey(draft, choice, planned);

  // A new text starts over: no reading, no stale error, first choice.
  useEffect(() => {
    setReading(null);
    setError(null);
    setChoice(0);
    // The last result stays until something new is typed.
    if (draft.trim()) setResult(null);
  }, [draft]);

  useEffect(() => {
    if (!result?.undo) return;
    setUndoVisible(true);
    const timer = setTimeout(() => setUndoVisible(false), UNDO_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [result]);

  async function execute(
    run: () => Promise<CommandOutcome>,
    fromReading: Reading | null,
    used: UsageCommand,
  ) {
    const ranOn = current.current;
    setBusy('running');
    setError(null);
    setConfirming(null);
    try {
      const outcome = fromReading
        ? await confirmReading(store, fromReading.input, fromReading.reading, run)
        : { ...(await run()), alias: null };
      services.usage.command(used);
      setResult(outcome);
      // Text typed while it ran is new: keep it.
      if (current.current === ranOn) setDraft('');
      setReading(null);
      if (fromReading) {
        // Settings → Commands in the main window shows what was learned.
        emitAppEvent('logs:changed', { tables: ['settings'] }).catch(() =>
          log.warn('could not announce what was learned'),
        );
        void learning.refetch();
      }
    } catch (thrown) {
      const { code, message } = toAppError(thrown);
      setError({ code, message });
    } finally {
      setBusy(null);
    }
  }

  async function ask(input: string) {
    setBusy('reading');
    setError(null);
    try {
      const askedOn = current.current;
      const read = await readCommand(services.device, input);
      // The text changed while the AI read it: this reading is for words no longer there, and
      // Enter must not run it (and wipe the new text).
      if (current.current !== askedOn) return;
      const next = planFor(deps, read.command, read.text, context.openTasks);
      if (next.kind === 'error') setError({ code: next.code, message: next.message });
      // Opening a page writes nothing: it opens without the second Enter (new-look.md §3).
      else if (next.kind === 'run' && opensPage(read.command)) {
        await execute(next.run, { input, reading: read, plan: next }, read.command);
      } else setReading({ input, reading: read, plan: next });
    } catch (thrown) {
      const { code, message } = toAppError(thrown);
      setError({ code, message });
    } finally {
      setBusy(null);
    }
  }

  /** Enter in command mode. The list of commands is the box's (capture-input.tsx runs its best). */
  async function submit(): Promise<void> {
    if (busy) return;
    if (reading) {
      const next = runnerOf(reading.plan, choice);
      if (next) await execute(next.run, reading, reading.reading.command);
      return;
    }
    if (typed?.plan.kind === 'ask_ai') return ask(typed.plan.input);
    if (!planned) return;
    if (planned.confirm && !armed) setConfirming(confirmKey(draft, choice, planned));
    else await execute(planned.run, null, planned.used);
  }

  /** Esc cancels a reading, ↑↓ pick among matching tasks. True when the key was used. */
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    const shown = reading?.plan ?? typed?.plan;
    // A held Enter must not be the second one too.
    if (event.key === 'Enter' && event.repeat && armed) {
      event.preventDefault();
      return true;
    }
    if (event.key === 'Escape' && (reading || armed)) {
      event.preventDefault();
      event.stopPropagation();
      setReading(null);
      setConfirming(null);
      return true;
    }
    if (shown?.kind === 'choose' && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setChoice((current) => (current + step + shown.options.length) % shown.options.length);
      return true;
    }
    return false;
  }

  /**
   * A command picked from the list that takes no text runs at once, as `/name` + Enter; one with
   * several changes shows them first, as that Enter would.
   */
  async function runNamed(name: string): Promise<void> {
    if (busy) return;
    const named = readTyped(`/${name}`, context);
    const next = named?.plan;
    // Several tasks fit: the person picks one first.
    const run = next?.kind === 'run' ? next : null;
    if (named && run && !run.confirm) {
      return execute(run.run, null, usedCommand(named.parsed, named.taught));
    }
    setDraft(`/${name} `);
    if (run) setConfirming(confirmKey(`/${name}`, 0, run));
  }

  /**
   * Ctrl+Z in an empty box, the same as `/undo`; or, with `undo`, a result's Undo button, which
   * takes back that result's change even if another was made since. A failed undo stays listed.
   */
  async function undoLast(undo?: CommandOutcome['undo']) {
    const entry = undo ? undoStack.find(undo) : undoStack.peek();
    if (!entry) {
      const message = undo ? 'Already undone' : 'Nothing to undo since Avchetan started';
      setResult({ message, undo: null, alias: null });
      return;
    }
    try {
      const message = await undoStack.run(entry);
      setResult({ message: message ?? 'Already undone', undo: null, alias: null });
    } catch (thrown) {
      const { code, message } = toAppError(thrown);
      setError({ code, message });
    }
  }

  const suggestions = reading ? [] : (typed?.suggestions ?? []);
  const panel = (
    <CommandPanel
      typed={typed}
      suggestions={suggestions}
      highlight={highlight ?? 0}
      asking={busy === 'reading'}
      reading={reading}
      choice={choice}
      armed={armed}
      error={error}
      result={result}
      undoVisible={undoVisible}
      onUndo={(undo) => void undoLast(undo)}
    />
  );

  return {
    active: typed !== null,
    /** The text names a command the user taught. */
    taught: typed?.taught ?? false,
    suggestions,
    submit,
    runNamed,
    undoLast,
    onKeyDown,
    panel,
    busy: busy !== null,
  };
}
