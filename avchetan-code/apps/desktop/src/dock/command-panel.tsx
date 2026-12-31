import {
  COMMANDS,
  type CommandOutcome,
  type CommandPlan,
  type CommandReading,
  type CommandSuggestion,
  type ShownList,
} from '@avchetan/core';
import { HelpLink } from '../help-link';
import type { TypedCommand } from '../services/typed-command';
import { DOCK_LIST_ID, dockRowId } from './dock-list';
import { PlanLine } from './plan-line';

export type CommandReadingShown = { reading: CommandReading; plan: CommandPlan };
export type CommandResult = CommandOutcome & { alias: string | null };

/** Everything under the capture box in command mode, and the last command's result. */
export function CommandPanel(props: {
  /** The text as a command; null when it isn't one. */
  typed: TypedCommand | null;
  suggestions: readonly CommandSuggestion[];
  highlight: number;
  asking: boolean;
  reading: CommandReadingShown | null;
  choice: number;
  /** The first Enter was pressed on a command with several changes. */
  armed: boolean;
  error: { code: string; message: string } | null;
  result: CommandResult | null;
  undoVisible: boolean;
  onUndo: (undo: CommandOutcome['undo']) => void;
}) {
  const { typed, suggestions, reading, choice, error } = props;
  const learned = typed?.parsed.viaAlias && !typed.taught ? typed.parsed : null;
  return (
    <div className="flex flex-col gap-1 px-1 pt-1 text-xs" aria-live="polite">
      {suggestions.length > 0 ? <SuggestionList rows={suggestions} lit={props.highlight} /> : null}
      {learned ? (
        <p className="text-ink-muted">
          {learned.word} = {learned.command} (learned)
        </p>
      ) : null}
      {props.asking ? <p className="text-ink-muted">Asking the AI to read this…</p> : null}
      {reading ? (
        <div className="flex flex-col gap-0.5 rounded-lg border border-accent/40 px-2 py-1.5">
          <p className="text-ink-muted">
            AI reads this as{' '}
            <span className="font-medium text-ink">
              /{reading.reading.command}
              {reading.reading.text ? ` ${reading.reading.text}` : ''}
            </span>
          </p>
          <PlanLine plan={reading.plan} choice={choice} />
          <p className="text-ink-muted">Enter to run · Esc to cancel</p>
        </div>
      ) : typed && suggestions.length === 0 ? (
        <PlanLine plan={typed.plan} choice={choice} armed={props.armed} />
      ) : null}
      {error ? (
        <p role="alert" className="text-danger">
          {error.message}. <HelpLink code={error.code} />
        </p>
      ) : null}
      {!typed && props.result ? (
        <ResultLines result={props.result} undoVisible={props.undoVisible} onUndo={props.onUndo} />
      ) : null}
    </div>
  );
}

/** What the last command did, with Undo and what it was asked to show. */
function ResultLines(props: {
  result: CommandResult;
  undoVisible: boolean;
  onUndo: (undo: CommandOutcome['undo']) => void;
}) {
  const { result } = props;
  return (
    <>
      <p className="flex items-center gap-2 text-ink-muted">
        <span>{result.message}</span>
        {result.alias ? <span>· learned “{result.alias}”</span> : null}
        {result.undo && props.undoVisible ? (
          <button
            type="button"
            className="rounded border border-line px-1.5 py-0.5 text-ink hover:bg-surface-raised"
            onClick={() => props.onUndo(result.undo)}
          >
            Undo
          </button>
        ) : null}
      </p>
      {result.lists?.map((list, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a finished result never reorders
        <ShownLines key={index} list={list} />
      ))}
    </>
  );
}

function SuggestionList(props: { rows: readonly CommandSuggestion[]; lit: number }) {
  return (
    <div id={DOCK_LIST_ID} role="listbox" aria-label="Commands" className="flex flex-col gap-0.5">
      {props.rows.map((row, index) => (
        <div
          key={row.name}
          id={dockRowId(index)}
          role="option"
          tabIndex={-1}
          aria-selected={index === props.lit}
          className={`flex gap-2 rounded px-1 ${index === props.lit ? 'bg-accent/15' : ''}`}
        >
          <span className="font-medium text-ink">
            {row.taught ? `/${row.name}` : COMMANDS[row.name].usage}
          </span>
          <span className="text-ink-muted">{row.taught ? 'yours' : COMMANDS[row.name].help}</span>
        </div>
      ))}
    </div>
  );
}

/** What one `show` step found. */
function ShownLines({ list }: { list: ShownList }) {
  return (
    <section aria-label={list.title}>
      <p className="font-medium text-ink">{list.title}</p>
      {list.lines.length === 0 ? <p className="text-ink-muted">Nothing</p> : null}
      <ul>
        {list.lines.map((line) => (
          <li key={line.id} className="truncate text-ink">
            {line.text}
          </li>
        ))}
      </ul>
      {list.more > 0 ? <p className="text-ink-muted">and {list.more} more</p> : null}
    </section>
  );
}
