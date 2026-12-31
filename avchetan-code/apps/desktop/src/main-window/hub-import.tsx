import { useMutation } from '@tanstack/react-query';
import { open } from '@tauri-apps/plugin-dialog';
import type { HubImport } from '../services/hub';
import { RecoveryKeyField } from './hub-encryption';
import { ActionError, QuietButton } from './ui';

/** Before the hub is first turned on: start empty, or with the data of a hub used before. */
export function HubImportChoice(props: {
  chosen: HubImport | null;
  onChange: (chosen: HubImport | null) => void;
  /** The chosen folder is encrypted, and no recovery key on this PC opens it. */
  needsKey: boolean;
}) {
  const { chosen, onChange } = props;
  const choose = useMutation({
    mutationFn: () => open({ directory: true, title: 'Choose the hub’s pglite-data folder' }),
    onSuccess: (folder) => {
      if (typeof folder === 'string') onChange({ folder, recoveryKey: '' });
    },
  });
  return (
    <div className="flex flex-col gap-1 text-sm">
      <div className="flex items-center gap-2">
        <QuietButton disabled={choose.isPending} onClick={() => choose.mutate()}>
          Use data from a hub I ran before…
        </QuietButton>
        {chosen ? (
          <QuietButton onClick={() => onChange(null)}>Start fresh instead</QuietButton>
        ) : null}
      </div>
      <p className="break-all text-ink-muted">
        {chosen
          ? `Will copy ${chosen.folder}. Phones paired with that hub pair again with this one.`
          : 'Starts with no data; this PC and your phone send theirs when they connect.'}
      </p>
      {chosen && (props.needsKey || chosen.recoveryKey) ? (
        <>
          <p>
            That hub's data is encrypted. Enter the recovery key it was used with, then turn on the
            hub.
          </p>
          <RecoveryKeyField
            value={chosen.recoveryKey}
            onChange={(recoveryKey) => onChange({ ...chosen, recoveryKey })}
          />
        </>
      ) : null}
      <ActionError errors={[choose.error]} />
    </div>
  );
}
