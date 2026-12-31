import type { HighlightPart } from '@avchetan/db/sqlite';
import { describeError, toAppError } from '@avchetan/shared';
import { isConnectionError } from '@avchetan/sync';
import { type ReactNode, useState } from 'react';
import { HelpLink, SetupCheckLink } from '../help-link';

export const panelClass = 'flex flex-col divide-y divide-line panel';
export const dangerSmallClass =
  'rounded-lg bg-danger px-3 py-1 text-xs text-on-danger disabled:opacity-50';
/** A label with its field under it. */
export const fieldLabelClass = 'flex flex-col gap-1';
export const fieldClass = 'rounded-lg border border-line bg-surface-raised px-2 py-1 text-sm';

export function QuietButton(props: {
  onClick: () => void;
  disabled?: boolean;
  /** An accessible name when the visible text alone is ambiguous ("Delete" in a list). */
  label?: string;
  /** For a button that opens or closes something below it. */
  expanded?: boolean;
  /**
   * Takes keyboard focus when it appears: only for a button that replaces the one just pressed
   * (Cancel in a confirm step), so focus isn't lost.
   */
  focusOnShow?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="rounded-lg border border-line px-2 py-1 text-xs hover:bg-surface disabled:opacity-50"
      aria-label={props.label}
      aria-expanded={props.expanded}
      // biome-ignore lint/a11y/noAutofocus: only set where the user's own press replaced the button
      autoFocus={props.focusOnShow}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/** Any failed action: what happened, and where the fix is. */
export function ActionError(props: { errors: readonly unknown[] }) {
  const error = props.errors.find(Boolean);
  if (!error) return null;
  const appError = toAppError(error);
  return (
    <p role="alert" className="text-sm text-danger">
      {describeError(appError).message}. <HelpLink code={appError.code} />
      {isConnectionError(appError.code) ? (
        <>
          {' · '}
          <SetupCheckLink />
        </>
      ) : null}
    </p>
  );
}

/** Text that turns into an input on click. Enter or leaving the field saves; Esc cancels. */
export function EditableText(props: {
  value: string;
  label: string;
  onSave: (next: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  if (draft === null) {
    return (
      <button
        type="button"
        className="min-w-0 break-words text-left hover:underline"
        title={`Edit ${props.label}`}
        onClick={() => setDraft(props.value)}
      >
        {props.value}
      </button>
    );
  }

  const commit = () => {
    const next = draft.trim();
    setDraft(null);
    if (next && next !== props.value) props.onSave(next);
  };
  return (
    <input
      aria-label={props.label}
      className={`${fieldClass} min-w-0 flex-1`}
      value={draft}
      // biome-ignore lint/a11y/noAutofocus: the user just asked to edit this text
      autoFocus
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(null);
      }}
    />
  );
}

/** "Merge into…" picker: choosing an option is the action. */
export function MergeSelect(props: {
  options: readonly { id: string; label: string }[];
  onMerge: (intoId: string) => void;
}) {
  return (
    <select
      aria-label="Merge into"
      className={`${fieldClass} text-xs`}
      value=""
      onChange={(event) => {
        if (event.target.value) props.onMerge(event.target.value);
      }}
    >
      <option value="">Merge into…</option>
      {props.options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.label}
        </option>
      ))}
    </select>
  );
}

/** "Show more" under a long list (finding-and-using-data.md §9); nothing once all are shown. */
export function ShowMore(props: { shown: number; total: number; onMore: () => void }) {
  const left = props.total - props.shown;
  if (left <= 0) return null;
  return (
    <div className="mt-2">
      <QuietButton onClick={props.onMore}>Show more ({left} left)</QuietButton>
    </div>
  );
}

/** Text with the words the search found marked. */
export function Highlighted(props: { parts: readonly HighlightPart[] }) {
  return (
    <>
      {props.parts.map((part, index) =>
        part.match ? (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts never reorder.
          <mark key={index} className="rounded-sm bg-accent/30 px-0.5 text-ink">
            {part.text}
          </mark>
        ) : (
          // biome-ignore lint/suspicious/noArrayIndexKey: parts never reorder.
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}
