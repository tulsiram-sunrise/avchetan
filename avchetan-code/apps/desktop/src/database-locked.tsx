import { describeError, toAppError } from '@avchetan/shared';
import { useEffect, useId, useState } from 'react';
import { HelpLink } from './help-link';
import type { DataFiles } from './native/data-files';
import { onAppEvent } from './native/events';

/** The codes `db_open` gives while this PC's database can't be opened (src-tauri/src/db_crypt/). */
export const LOCKED_CODES = ['database_needs_recovery_key', 'database_key_lost'] as const;
export type LockedCode = (typeof LOCKED_CODES)[number];

export function isLockedCode(code: string): code is LockedCode {
  return (LOCKED_CODES as readonly string[]).includes(code);
}

const panelClass = 'm-3 flex flex-col gap-2 panel p-panel text-sm';
const buttonClass = 'rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50';
const quietClass =
  'rounded-lg border border-line px-2 py-1 text-xs hover:bg-surface disabled:opacity-50';

/** Shown while the database takes long to open: the one time it is encrypted (security spec §13). */
export function OpeningDatabase() {
  return (
    <div role="status" className={panelClass}>
      <p className="font-medium">Opening your data…</p>
      <p className="text-ink-muted">
        The first start after the update encrypts this PC's data, one time. It can take a minute.
        Keep Avchetan open.
      </p>
    </div>
  );
}

function ErrorLine(props: { error: unknown }) {
  if (!props.error) return null;
  const appError = toAppError(props.error);
  return (
    <p role="alert" className="text-danger">
      {describeError(appError).message}. <HelpLink code={appError.code} />
    </p>
  );
}

/**
 * This PC's database is encrypted but its key is gone from Credential Manager (Windows
 * reinstalled, or the folder copied from another PC). The recovery key opens the copy of the key
 * kept next to the database; without it, the locked file can be moved aside to start fresh.
 * Every window shows this; once one opens the database, all reload.
 */
export function DatabaseLocked(props: { code: LockedCode; files: DataFiles }) {
  const { files } = props;
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirmFresh, setConfirmFresh] = useState(false);
  const fieldId = useId();

  useEffect(() => {
    const unsubscribe = onAppEvent('database:ready', () => window.location.reload());
    return () => {
      unsubscribe.then((stop) => stop()).catch(() => undefined);
    };
  }, []);

  const attempt = async (action: () => Promise<null>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
      window.location.reload();
    } catch (failure) {
      setError(failure);
      setBusy(false);
    }
  };

  return (
    <div className={panelClass}>
      <p className="font-medium">This PC's data is locked.</p>
      {props.code === 'database_needs_recovery_key' ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void attempt(() => files.unlockDatabase(text));
          }}
        >
          <p className="text-ink-muted">
            Its key isn't in Windows' Credential Manager any more, as after Windows is reinstalled.
            Your recovery key opens it: paste it from the file you saved, or copy it from Settings →
            Your data on another of your devices.
          </p>
          <label htmlFor={fieldId} className="font-medium">
            Recovery key
          </label>
          <textarea
            id={fieldId}
            className="rounded-lg border border-line bg-surface-raised px-2 py-1 font-mono text-sm"
            rows={2}
            spellCheck={false}
            autoComplete="off"
            value={text}
            onChange={(event) => setText(event.target.value)}
          />
          <div>
            <button type="submit" className={buttonClass} disabled={busy || text.trim() === ''}>
              {busy ? 'Opening…' : 'Open my data'}
            </button>
          </div>
        </form>
      ) : (
        <p className="text-ink-muted">
          Its key is gone from Windows' Credential Manager, and there's no copy of it that your
          recovery key could open.
        </p>
      )}
      <ErrorLine error={error} />
      <p className="pt-2 text-ink-muted">
        No way to open it? Start fresh: the locked file is moved aside, not deleted, and Avchetan
        starts with no entries. A PC that syncs gets its entries back from your hub.{' '}
        <HelpLink code={props.code} />
      </p>
      <div className="flex gap-2">
        {confirmFresh ? (
          <>
            <button
              type="button"
              className="rounded-lg bg-danger px-3 py-1.5 text-sm text-on-danger disabled:opacity-50"
              disabled={busy}
              onClick={() => void attempt(() => files.startFresh())}
            >
              Yes, start fresh
            </button>
            <button
              type="button"
              className={quietClass}
              // biome-ignore lint/a11y/noAutofocus: replaces the Start fresh… button just pressed
              autoFocus
              onClick={() => setConfirmFresh(false)}
            >
              Cancel
            </button>
          </>
        ) : (
          <button type="button" className={quietClass} onClick={() => setConfirmFresh(true)}>
            Start fresh…
          </button>
        )}
      </div>
    </div>
  );
}
