import type { RecipeBody } from '@avchetan/shared';
import type { ReactNode } from 'react';
import { TryIt } from './try-it';
import { ActionError, QuietButton } from './ui';

/** The frame of the command and shortcut forms: Save, Cancel and Esc. */
export function TaughtForm(props: {
  label: string;
  saving: boolean;
  error: unknown;
  /** What the AI couldn't fill in. */
  notes?: readonly string[] | undefined;
  /** What *Try it* shows, once pressed. */
  tried: (RecipeBody & { name: string }) | null;
  onTry: () => void;
  onSave: () => void;
  onCancel: () => void;
  children: ReactNode;
}) {
  return (
    <form
      aria-label={props.label}
      className="flex flex-col gap-3 rounded-lg border border-line p-3 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        props.onSave();
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        props.onCancel();
      }}
    >
      <h3 className="font-medium">{props.label}</h3>
      {props.notes?.map((note) => (
        <p key={note} role="status">
          {note}
        </p>
      ))}
      {props.children}
      {props.tried ? <TryIt recipe={props.tried} /> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1 text-xs text-on-accent disabled:opacity-50"
          disabled={props.saving}
        >
          {props.saving ? 'Saving…' : 'Save'}
        </button>
        <QuietButton disabled={props.saving} onClick={props.onTry}>
          Try it
        </QuietButton>
        <QuietButton disabled={props.saving} onClick={props.onCancel}>
          Cancel
        </QuietButton>
      </div>
      <ActionError errors={[props.error]} />
    </form>
  );
}

/** What to do about a value that can't be saved. */
export function Problem({ text }: { text: string | null | undefined }) {
  return text ? (
    <p role="alert" className="text-xs text-danger">
      {text}
    </p>
  ) : null;
}
