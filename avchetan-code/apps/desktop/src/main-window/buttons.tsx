import { type ReactNode, useState } from 'react';
import { Icon } from './frame/icon';
import { ActionError, fieldClass, QuietButton } from './ui';

/**
 * The buttons that stand out (docs/conventions/ui.md#buttons): the one a form is for, and those
 * that delete or can't be taken back. Everything else is a QuietButton.
 */

/** The main thing to press: at most one in a form or card. */
export function MainButton(props: {
  /** Leave out for the button that submits its form. */
  onClick?: () => void;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type={props.onClick ? 'button' : 'submit'}
      className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent disabled:opacity-50"
      disabled={props.disabled}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}

/**
 * Deletes, disconnects or can't be undone: red words with a bin, so it never looks like the
 * buttons beside it. `solid` is the last step, inside the question that asks first.
 */
export function DangerButton(props: {
  onClick: () => void;
  disabled?: boolean | undefined;
  /** An accessible name when the visible text alone is ambiguous ("Delete" in a list). */
  label?: string | undefined;
  solid?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs disabled:opacity-50 ${
        props.solid ? 'bg-danger text-on-danger' : 'border border-line text-danger hover:bg-surface'
      }`}
      aria-label={props.label}
      disabled={props.disabled}
      onClick={props.onClick}
    >
      <Icon name="trash" size={14} />
      {props.children}
    </button>
  );
}

/** What is lost, then the action by its name and Cancel, which has the focus. */
export function Question(props: {
  children: ReactNode;
  action: string;
  disabled?: boolean | undefined;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="alertdialog"
      aria-label={props.action}
      className="flex flex-wrap items-center gap-2 rounded-lg border border-line px-3 py-2 text-sm"
    >
      <span>{props.children}</span>
      <DangerButton solid disabled={props.disabled} onClick={props.onConfirm}>
        {props.action}
      </DangerButton>
      <QuietButton focusOnShow disabled={props.disabled ?? false} onClick={props.onCancel}>
        Cancel
      </QuietButton>
    </div>
  );
}

/** A danger button that asks before it does something with no Undo. */
export function AskFirst(props: {
  button: string;
  label?: string;
  question: ReactNode;
  action: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <DangerButton label={props.label} disabled={props.disabled} onClick={() => setAsking(true)}>
        {props.button}
      </DangerButton>
    );
  }
  return (
    <Question
      action={props.action}
      disabled={props.disabled}
      onConfirm={() => {
        setAsking(false);
        props.onConfirm();
      }}
      onCancel={() => setAsking(false)}
    >
      {props.question}
    </Question>
  );
}

/** "Merge into…": pick what to merge into, then say yes, since a merge can't be undone. */
export function MergeSelect(props: {
  /** What goes away, as the question names it. */
  name: string;
  options: readonly { id: string; label: string }[];
  disabled?: boolean;
  error?: unknown;
  onMerge: (intoId: string) => void;
}) {
  const [into, setInto] = useState<{ id: string; label: string } | null>(null);
  return (
    <>
      <select
        aria-label={`Merge ${props.name} into`}
        className={`${fieldClass} text-xs`}
        value={into?.id ?? ''}
        disabled={props.disabled}
        onChange={(event) =>
          setInto(props.options.find(({ id }) => id === event.target.value) ?? null)
        }
      >
        <option value="">Merge into…</option>
        {props.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
      {into ? (
        <Question
          action="Merge"
          disabled={props.disabled}
          onConfirm={() => {
            setInto(null);
            props.onMerge(into.id);
          }}
          onCancel={() => setInto(null)}
        >
          Merge {props.name} into {into.label}? Everything moves there, and this can't be undone.
        </Question>
      ) : null}
      <ActionError errors={[props.error]} />
    </>
  );
}
