import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { HelpLink } from '../help-link';
import type { HubStatus } from '../native/hub';
import { useServices } from '../services-context';
import { Row } from './hub-checklist';
import { ActionError, fieldClass, QuietButton } from './ui';

export const HUB_STATUS_KEY = ['native', 'hub'] as const;

/** Whether the hub's own data on this PC is encrypted, and what it waits for (ADR-0045). */
export function HubDataRow(props: { status: HubStatus }) {
  const { hub } = useServices().platform;
  const queryClient = useQueryClient();
  const restart = useMutation({
    // The hub encrypts as it starts.
    mutationFn: () => hub.configure(props.status.config),
    onSuccess: (next) => queryClient.setQueryData(HUB_STATUS_KEY, next),
  });
  const restartButton = (text: string) => (
    <div>
      <QuietButton disabled={restart.isPending} onClick={() => restart.mutate()}>
        {text}
      </QuietButton>
      <ActionError errors={[restart.error]} />
    </div>
  );
  const { data } = props.status;
  switch (data?.kind) {
    case undefined:
      return null;
    case 'encrypting':
      return (
        <Row state="checking" title="Encrypting your hub's data…">
          <span className="text-ink-muted">
            Once, after a backup. Your devices keep their entries and sync afterwards.
          </span>
        </Row>
      );
    case 'encrypted':
      return <Row state="ok" title="Your hub's data on this PC is encrypted" />;
    case 'needs_recovery_key':
      return (
        <Row state="todo" title="Your hub's data isn't encrypted yet">
          <span className="text-ink-muted">
            It needs your recovery key first: make or enter it under Your data in Settings.
          </span>
        </Row>
      );
    case 'ready':
      return (
        <Row state="todo" title="Your hub's data isn't encrypted yet">
          <span className="text-ink-muted">
            It will be the next time the hub starts. Or restart the hub now; syncing pauses for a
            moment.
          </span>
          {restartButton('Encrypt now')}
        </Row>
      );
    case 'failed':
      return (
        <Row
          state="todo"
          title={
            data.neededMb
              ? `Encrypting your hub's data needs ${data.neededMb} MB of free space`
              : "Your hub's data couldn't be encrypted yet"
          }
        >
          <span className="text-ink-muted">
            The hub runs as before and tries again each time it starts.{' '}
            <HelpLink code={data.code} />
          </span>
          {restartButton('Try again')}
        </Row>
      );
  }
}

/** Where a recovery key is typed or pasted, for data this PC has no key to. */
export function RecoveryKeyField(props: { value: string; onChange: (text: string) => void }) {
  const id = useId();
  return (
    <>
      <label htmlFor={id} className="text-sm font-medium">
        Recovery key
      </label>
      <textarea
        id={id}
        className={`${fieldClass} font-mono`}
        rows={2}
        spellCheck={false}
        autoComplete="off"
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
      />
    </>
  );
}

/** The hub's data is encrypted and its key isn't on this PC any more: the recovery key opens it. */
export function HubLocked(props: { onChanged: (status: HubStatus) => void }) {
  const { hub } = useServices().platform;
  const [text, setText] = useState('');
  const unlock = useMutation({
    mutationFn: () => hub.unlock(text),
    onSuccess: (next) => {
      setText('');
      props.onChanged(next);
    },
  });
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <p className="font-medium">Your hub's data is locked.</p>
      <p className="text-ink-muted">
        Its key isn't in Windows' Credential Manager, as after Windows is reinstalled. Your recovery
        key opens it: paste it from the file you saved, or copy it from Settings → Your data on
        another of your devices.
      </p>
      <RecoveryKeyField value={text} onChange={setText} />
      <div>
        <QuietButton
          disabled={unlock.isPending || text.trim() === ''}
          onClick={() => unlock.mutate()}
        >
          {unlock.isPending ? 'Opening…' : "Open the hub's data"}
        </QuietButton>
      </div>
      <ActionError errors={[unlock.error]} />
    </div>
  );
}
