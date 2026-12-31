import { CAPTURE_MODE_BADGES, type CaptureMode } from '@avchetan/core';
import { type SubmitKey, submitHint } from '../services/submit-key';

/** What Enter will do, changing as you type (docs/product/capture-box-redesign.md#4-mode-badge). */
export function ModeBadge(props: { mode: CaptureMode }) {
  const badge = CAPTURE_MODE_BADGES[props.mode];
  return (
    <span
      role="status"
      aria-label={`Mode: ${badge.label}`}
      className={`mt-1 flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${
        props.mode === 'private' ? 'bg-ink/10 text-ink' : 'bg-accent/15 text-accent'
      }`}
    >
      <span aria-hidden="true">{badge.icon}</span>
      {badge.label}
    </span>
  );
}

/** The quiet line under the box: what the keys do, or that the entry was saved. */
export function BoxHint(props: {
  saved: boolean;
  draft: string;
  mode: CaptureMode;
  submitKey: SubmitKey;
  /** False while Esc does something else first (a shortcut's line says what). */
  escCloses: boolean;
}) {
  const { saved, draft, mode, submitKey, escCloses } = props;
  if (saved) {
    return (
      <p id="capture-hint" role="status" className="px-1 pt-1 text-xs text-ok">
        ✓ Saved · Ctrl+Z to take back
      </p>
    );
  }
  const runs = mode === 'command' || mode === 'find';
  return (
    <p id="capture-hint" className="px-1 pt-1 text-xs text-ink-muted">
      {draft
        ? `${submitHint(submitKey, mode === 'ask' ? 'ask' : runs ? 'run' : 'save')}${escCloses ? ' · Esc to close' : ''}`
        : '#tag  ·  !private  ·  ?question  ·  /command  ·  Esc to close'}
    </p>
  );
}
