import { createLogger, localDate } from '@avchetan/shared';
import { groupRecoveryKey, type RecoveryKey, recoveryKeyFileText } from '@avchetan/sync';
import { useEffect, useId, useRef, useState } from 'react';
import { GUIDE_URL, openExternal } from '../help';
import { emitAppEvent } from '../native/events';
import {
  useCopyPrivate,
  useEnterRecoveryKey,
  useKeyReplacesOlder,
  useMakeNewRecoveryKey,
  useMarkRecoveryKeySaved,
  useNewKeyWay,
  useNewRecoveryKey,
  useRecoveryState,
  useSaveRecoveryKeyFile,
  useShowRecoveryKey,
} from '../queries/recovery-key';
import { useServices } from '../services-context';
import { useHelloAvailable } from './app-lock-setting';
import { ActionError, fieldClass, QuietButton } from './ui';

const log = createLogger('recovery-key');

const GUIDE = `${GUIDE_URL}/backup-and-restore#your-recovery-key`;

function GuideLink() {
  return (
    <a
      href={GUIDE}
      className="text-accent underline"
      onClick={(event) => {
        event.preventDefault();
        void openExternal(GUIDE);
      }}
    >
      About the recovery key
    </a>
  );
}

/** The key in groups of five, with Copy and Save as a file. */
function KeyWithActions({ recoveryKey }: { recoveryKey: RecoveryKey }) {
  const { store, timeZone } = useServices();
  const copy = useCopyPrivate();
  const save = useSaveRecoveryKeyFile();
  const { head, groups } = groupRecoveryKey(recoveryKey);
  const fileText = () =>
    recoveryKeyFileText(recoveryKey, localDate(store.clock.now(), timeZone.current()));

  return (
    <div className="flex flex-col gap-3">
      {/* Each group its own span, so a screen reader reads it in groups, not as one word. */}
      <div className="select-all rounded-lg border border-line bg-surface-raised p-4 font-mono text-base leading-relaxed tracking-wider">
        {head}
        <br />
        {groups.map((group, index) => (
          // The groups are fixed for one key; the index tells two equal groups apart.
          // biome-ignore lint/suspicious/noArrayIndexKey: a key's groups never reorder
          <span key={index}>{index === 0 ? group : ` ${group}`}</span>
        ))}
      </div>
      <div className="flex items-center gap-2 text-sm">
        <QuietButton disabled={copy.isPending} onClick={() => copy.mutate(recoveryKey)}>
          Copy
        </QuietButton>
        <QuietButton disabled={save.isPending} onClick={() => save.mutate(fileText())}>
          Save as a file
        </QuietButton>
        <span role="status" className="break-all text-ink-muted">
          {copy.isSuccess
            ? 'Copied. Windows keeps it out of the clipboard history, and Avchetan clears it in a minute.'
            : save.data
              ? `Saved to ${save.data}`
              : ''}
        </span>
      </div>
      <ActionError errors={[copy.error, save.error]} />
    </div>
  );
}

/**
 * Shown once, full screen, on the PC that made the key (decided 2026-12-04): the app goes on
 * only after *I've saved it*.
 */
export function RecoveryKeyScreen() {
  const key = useNewRecoveryKey(true);
  const replaces = useKeyReplacesOlder(true);
  const way = useNewKeyWay();
  const saved = useMarkRecoveryKeySaved();
  // The screen replaces whatever was open (Settings, after a new key): focus starts at its title,
  // so a screen reader reads it and Tab goes on to Copy.
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => title.current?.focus(), []);

  return (
    <main className="mx-auto flex h-screen max-w-2xl flex-col justify-center gap-4 p-8">
      <h1 ref={title} tabIndex={-1} className="text-xl font-semibold outline-none">
        {replaces.data ? 'Your new recovery key' : 'Your recovery key'}
      </h1>
      {replaces.data ? (
        <p className="text-sm">
          This key replaces your old one. New backups and exports use it from now on.{' '}
          {way.data === 'hub'
            ? 'Your other devices get it the next time they sync; a removed device doesn’t. '
            : ''}
          Keep it somewhere safe and away from this PC: a password manager, or printed and put away.
          Anyone who has it can open your backups.
        </p>
      ) : (
        <p className="text-sm">
          This key opens your encrypted backups and exports if this PC is lost or Windows is
          reinstalled. Your other devices get the same key when they pair. Keep it somewhere safe
          and away from this PC: a password manager, or printed and put away. Anyone who has it can
          open your backups.
        </p>
      )}
      {key.data ? <KeyWithActions recoveryKey={key.data} /> : null}
      {replaces.data ? (
        <p className="text-sm text-ink-muted">
          Backups and exports made before now still open only with the old key. Your devices keep it
          to open them in Avchetan. Keep your saved old key too, marked as old, for about a week
          until those backups are replaced, and longer if you still need an export you saved
          elsewhere.
        </p>
      ) : null}
      <p className="text-sm text-ink-muted">
        You can see it again in Settings → Your data, after Windows Hello. <GuideLink />
      </p>
      <div>
        <button
          type="button"
          className="rounded-lg bg-accent px-4 py-2 text-sm font-medium text-on-accent disabled:opacity-50"
          disabled={!key.data || saved.isPending}
          onClick={() => saved.mutate()}
        >
          I've saved it
        </button>
      </div>
      <ActionError errors={[key.error, saved.error]} />
    </main>
  );
}

/**
 * **Make a new recovery key…** (answers spec §1): explains what happens, then Windows Hello, then
 * the new key full screen once. Also offered by **Remove** on the Devices list.
 */
function MakeNewRecoveryKey({ way }: { way: 'hub' | 'alone' }) {
  const make = useMakeNewRecoveryKey();
  const [open, setOpen] = useState(false);
  // After Cancel, focus goes back to the button that opened it.
  const [cancelled, setCancelled] = useState(false);

  if (!open) {
    return (
      <div>
        <QuietButton focusOnShow={cancelled} onClick={() => setOpen(true)}>
          Make a new recovery key…
        </QuietButton>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <p>
        Make a new key if a device that had it was lost or stolen, or someone saw it. The old key
        then opens nothing made from now on.
      </p>
      <p className="text-ink-muted">
        {way === 'hub'
          ? 'Your other paired devices get the new key the next time they sync. '
          : 'This PC has no hub, so it is the only device that gets it. '}
        Backups and exports made before now stay locked with the old key, which your devices keep to
        open them. You'll see the new key once, to save it.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={make.isPending}
          onClick={() => make.mutate()}
        >
          {make.isPending ? 'Making a new key…' : 'Make a new key'}
        </button>
        <QuietButton
          focusOnShow
          disabled={make.isPending}
          onClick={() => {
            setOpen(false);
            setCancelled(true);
          }}
        >
          Cancel
        </QuietButton>
      </div>
      {make.data === 'refused' ? (
        <p role="status" className="text-ink-muted">
          Windows Hello didn't confirm it's you, so no new key was made.
        </p>
      ) : null}
      <ActionError errors={[make.error]} />
    </div>
  );
}

/** For a PC whose hub already has a key this PC doesn't hold. */
function EnterRecoveryKey() {
  const enter = useEnterRecoveryKey();
  const [text, setText] = useState('');
  const fieldId = useId();

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        enter.mutate(text, { onSuccess: () => setText('') });
      }}
    >
      <p className="text-sm">
        Your hub has a recovery key this PC doesn't have yet. Copy it from Settings → Your data on a
        PC that has it, or from the file you saved, and paste it here.
      </p>
      <label htmlFor={fieldId} className="text-sm font-medium">
        Recovery key
      </label>
      <textarea
        id={fieldId}
        className={`${fieldClass} font-mono`}
        rows={2}
        spellCheck={false}
        autoComplete="off"
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <div>
        <button
          type="submit"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={enter.isPending || text.trim() === ''}
        >
          Use this key
        </button>
      </div>
      <ActionError errors={[enter.error]} />
    </form>
  );
}

/** Settings → Your data → Recovery key. */
export function RecoveryKeySetting() {
  const state = useRecoveryState();
  const show = useShowRecoveryKey();
  const hello = useHelloAvailable();
  const way = useNewKeyWay();
  const shown = show.data?.kind === 'shown' ? show.data.key : null;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Recovery key</h2>
      {state.data === 'enter_key' ? <EnterRecoveryKey /> : null}
      {state.data === 'none' ? (
        <p className="text-sm text-ink-muted">
          This PC gets your recovery key when it pairs with your hub. <GuideLink />
        </p>
      ) : null}
      {state.data === 'ready' || state.data === 'show_once' ? (
        <>
          <p className="text-sm text-ink-muted">
            It opens your encrypted backups and exports on a new device. <GuideLink />
          </p>
          {shown ? (
            <>
              <KeyWithActions recoveryKey={shown} />
              <div>
                <QuietButton focusOnShow onClick={() => show.reset()}>
                  Hide the key
                </QuietButton>
              </div>
            </>
          ) : (
            <div>
              <QuietButton disabled={show.isPending} onClick={() => show.mutate()}>
                Show recovery key
              </QuietButton>
            </div>
          )}
          {show.data?.kind === 'refused' ? (
            <p role="status" className="text-sm text-ink-muted">
              Windows Hello didn't confirm it's you, so the key stays hidden.
            </p>
          ) : null}
          {hello.data === false && !shown ? (
            <p className="text-sm text-ink-muted">
              Set up Windows Hello (a PIN, face or fingerprint) so only you can see the key here.
            </p>
          ) : null}
          {way.data && !shown ? <MakeNewRecoveryKey way={way.data} /> : null}
        </>
      ) : null}
      <ActionError errors={[state.error, show.error]} />
    </section>
  );
}

/** On Days, while the hub has a key this PC doesn't hold: backups wait for it. */
export function RecoveryKeyBanner() {
  const state = useRecoveryState();
  if (state.data !== 'enter_key') return null;
  return (
    <div role="alert" className="mb-4 flex flex-col gap-1 rounded-lg bg-warn/15 px-4 py-3 text-sm">
      <p className="font-medium">Enter your recovery key on this PC</p>
      <p className="text-ink-muted">
        Your hub has a recovery key this PC doesn't have yet. Until you enter it, this PC can't make
        encrypted backups. <GuideLink />
      </p>
      <div>
        <QuietButton
          onClick={() =>
            void emitAppEvent('main:navigate', { view: 'settings', tab: 'data' }).catch(() =>
              log.warn('could not open Your data'),
            )
          }
        >
          Enter recovery key
        </QuietButton>
      </div>
    </div>
  );
}
