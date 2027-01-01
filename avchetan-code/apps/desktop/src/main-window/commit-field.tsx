import { useEffect, useState } from 'react';
import { fieldClass } from './ui';

/**
 * A field whose value counts when you leave it or press Enter, not while you type: a half-typed
 * time must not move its row. Something that isn't a value puts the last one back.
 */
export function CommitField(props: {
  type: 'text' | 'time' | 'number';
  label: string;
  value: string;
  /** False when the text can't be used. */
  onCommit: (next: string) => boolean;
  className?: string;
  step?: number;
}) {
  const { value } = props;
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value && !props.onCommit(draft)) setDraft(value);
  };
  return (
    <input
      type={props.type}
      aria-label={props.label}
      className={`${fieldClass} ${props.className ?? ''}`}
      value={draft}
      step={props.step}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(value);
      }}
    />
  );
}
