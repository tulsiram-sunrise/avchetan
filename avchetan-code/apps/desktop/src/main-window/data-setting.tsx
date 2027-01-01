import { BACKUPS_KEPT, type ExportKind, loadBackupFolder } from '@avchetan/db/sqlite';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { HelpLink } from '../help-link';
import type { DbEncryption } from '../native/data-files';
import { useBackupsWaitForKey, useDbEncryption, useRecoveryState } from '../queries/recovery-key';
import { backUpNow, exportEverything, pickBackupFolder, stopBackupFolder } from '../services/data';
import { useServices } from '../services-context';
import { RecoveryKeySetting } from './recovery-key';
import { ActionError, QuietButton } from './ui';

const BACKUPS_KEY = ['native', 'backups'] as const;
const FOLDER_KEY = ['backups', 'folder'] as const;

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/** Export everything, and the daily backups the dock makes (docs/user-guide/backup-and-restore.md). */
export function DataSetting() {
  return (
    <>
      <DataFiles />
      <RecoveryKeySetting />
    </>
  );
}

function DataFiles() {
  const services = useServices();
  const { files } = services.platform;
  const queryClient = useQueryClient();
  const backups = useQuery({ queryKey: BACKUPS_KEY, queryFn: () => files.listBackups() });
  const backup = useMutation({
    mutationFn: () => backUpNow(services),
    onSuccess: (list) => queryClient.setQueryData(BACKUPS_KEY, list),
    onSettled: () => queryClient.invalidateQueries({ queryKey: FOLDER_KEY }),
  });
  const openFolder = useMutation({ mutationFn: files.openFolder });
  const newest = backups.data?.files[0];
  const waitsForKey = useBackupsWaitForKey().data === true;
  // Its hub has a key this PC wasn't given: the form under Recovery key takes it.
  const canEnterKey = useRecoveryState().data === 'enter_key';

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Your data</h2>
      <ExportSetting onOpenFolder={() => openFolder.mutate('exports')} />
      <p className="pt-2 text-sm text-ink-muted">
        An encrypted copy of this PC's database is made every day; the last {BACKUPS_KEPT} are kept.{' '}
        {newest
          ? `Latest: ${newest.name} (${megabytes(newest.sizeBytes)}).`
          : backups.isSuccess
            ? 'No backup yet.'
            : null}
      </p>
      {waitsForKey ? (
        <p role="status" className="text-sm text-danger">
          Backups wait for your recovery key.{' '}
          {canEnterKey
            ? 'Enter it under Recovery key below.'
            : 'This PC gets it when it pairs with your hub.'}{' '}
          <HelpLink code="backup_needs_recovery_key" />
        </p>
      ) : null}
      <div className="flex gap-2">
        <QuietButton disabled={backup.isPending} onClick={() => backup.mutate()}>
          {backup.isPending ? 'Backing up…' : 'Back up now'}
        </QuietButton>
        <QuietButton onClick={() => openFolder.mutate('backups')}>Open backups folder</QuietButton>
      </div>
      <BackupFolderSetting />
      <ActionError errors={[backup.error, backups.error, openFolder.error]} />
      <DatabaseEncryption />
    </section>
  );
}

const ENCRYPTION_TEXT: Record<Exclude<DbEncryption, 'encrypted'>, string> = {
  waits_for_recovery_key:
    "This PC's database isn't encrypted yet. It will be at the first start after this PC has your recovery key.",
  encrypts_at_next_start:
    "This PC's database will be encrypted the next time Avchetan starts: quit it from the tray and start it again.",
  encrypt_failed:
    "Encrypting this PC's database didn't work, so it stays unencrypted for now. Avchetan tries again at the next start.",
};

/** Whether this PC's database file is encrypted (security spec §13). */
function DatabaseEncryption() {
  const encryption = useDbEncryption();
  if (!encryption.data) return <ActionError errors={[encryption.error]} />;
  if (encryption.data === 'encrypted') {
    return (
      <p className="text-sm text-ink-muted">
        This PC's database is encrypted; its key is in Windows' Credential Manager.
      </p>
    );
  }
  return (
    <p
      role="status"
      className={`text-sm ${encryption.data === 'encrypt_failed' ? 'text-danger' : 'text-ink-muted'}`}
    >
      {ENCRYPTION_TEXT[encryption.data]}{' '}
      <HelpLink
        code={
          encryption.data === 'encrypt_failed'
            ? 'database_encrypt_failed'
            : 'database_waits_for_recovery_key'
        }
      />
    </p>
  );
}

/**
 * "Export everything" asks each time (security spec §12): an AES-256 ZIP locked with the recovery
 * key, the default, or the plain files after a one-line warning.
 */
function ExportSetting(props: { onOpenFolder: () => void }) {
  const services = useServices();
  const [step, setStep] = useState<'closed' | 'choose' | 'plain'>('closed');
  const state = useRecoveryState().data;
  const hasKey = state === 'ready' || state === 'show_once';
  const exported = useMutation({
    mutationFn: (kind: ExportKind) => exportEverything(services, kind),
    onSuccess: () => setStep('closed'),
  });
  const start = (kind: ExportKind) => {
    exported.reset();
    exported.mutate(kind);
  };

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-ink-muted">
        Export saves every entry and everything organized from it as JSON, plus a CSV per table that
        opens in a spreadsheet. Keys and settings are not included.
      </p>
      <div className="flex gap-2">
        <QuietButton
          disabled={exported.isPending}
          expanded={step !== 'closed'}
          onClick={() => setStep(step === 'closed' ? 'choose' : 'closed')}
        >
          {exported.isPending ? 'Exporting…' : 'Export everything'}
        </QuietButton>
        <QuietButton onClick={props.onOpenFolder}>Open exports folder</QuietButton>
      </div>
      {step === 'choose' ? (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-2">
          <p className="text-sm text-ink-muted">
            Encrypted makes one ZIP that opens with your recovery key as its password, in 7-Zip or
            another program that reads AES ZIPs (Windows' own ZIP viewer can't).
          </p>
          {hasKey ? null : (
            <p role="status" className="text-sm text-danger">
              Encrypted exports need your recovery key.{' '}
              {state === 'enter_key'
                ? 'Enter it under Recovery key below.'
                : 'This PC gets it when it pairs with your hub.'}{' '}
              <HelpLink code="export_needs_recovery_key" />
            </p>
          )}
          <div className="flex gap-2">
            <QuietButton
              disabled={!hasKey || exported.isPending}
              onClick={() => start('encrypted')}
            >
              Encrypted ZIP (recommended)
            </QuietButton>
            <QuietButton disabled={exported.isPending} onClick={() => setStep('plain')}>
              Plain files…
            </QuietButton>
          </div>
        </div>
      ) : step === 'plain' ? (
        <div className="flex flex-col gap-2 rounded-lg border border-line p-2">
          <p role="alert" className="text-sm text-danger">
            Plain files aren't encrypted: anyone who gets the folder can read everything in it.
          </p>
          <div className="flex gap-2">
            <QuietButton disabled={exported.isPending} onClick={() => start('plain')}>
              Export plain files
            </QuietButton>
            <QuietButton
              focusOnShow
              disabled={exported.isPending}
              onClick={() => setStep('choose')}
            >
              Back
            </QuietButton>
          </div>
        </div>
      ) : null}
      {exported.data ? (
        <p role="status" className="break-all text-sm text-ink-muted">
          Saved to {exported.data}
          {exported.variables === 'encrypted'
            ? '. Its password is your recovery key, exactly as in the file you saved.'
            : null}
        </p>
      ) : null}
      <ActionError errors={[exported.error]} />
    </div>
  );
}

/**
 * "Also save backups to…" (security spec §11): a OneDrive folder or a USB drive keeps the last
 * copies too. A folder that has gone away is a line here with its fix, never a popup.
 */
function BackupFolderSetting() {
  const services = useServices();
  const queryClient = useQueryClient();
  const state = useQuery({
    queryKey: FOLDER_KEY,
    queryFn: () => loadBackupFolder(services.store),
    // The dock makes the daily copy; this window may have been open before it did.
    refetchOnWindowFocus: 'always',
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: FOLDER_KEY });
  const pick = useMutation({
    mutationFn: () => pickBackupFolder(services),
    onSuccess: (list) => {
      if (list) queryClient.setQueryData(BACKUPS_KEY, list);
    },
    onSettled: refresh,
  });
  const stop = useMutation({ mutationFn: () => stopBackupFolder(services), onSettled: refresh });
  const folder = state.data?.folder;
  const problem = state.data?.problem;

  return (
    <div className="flex flex-col gap-2 pt-2">
      <p className="break-all text-sm text-ink-muted">
        {folder
          ? `Also saved to ${folder.name}; the last ${BACKUPS_KEPT} copies are kept there.`
          : 'Also save the encrypted copies to a folder of your choice, such as a OneDrive folder or a USB drive, so they outlive this PC.'}
      </p>
      {problem === 'backup_folder_missing' ? (
        <p role="status" className="text-sm text-danger">
          That folder can't be found. Plug the drive back in and choose Back up now, or choose
          another folder. <HelpLink code="backup_folder_missing" />
        </p>
      ) : problem === 'backup_folder_failed' ? (
        <p role="status" className="text-sm text-danger">
          The last copy couldn't be saved there. Check the drive has space, then choose Back up now.{' '}
          <HelpLink code="backup_folder_failed" />
        </p>
      ) : null}
      <div className="flex gap-2">
        <QuietButton disabled={pick.isPending} onClick={() => pick.mutate()}>
          {folder ? 'Choose another folder…' : 'Also save backups to…'}
        </QuietButton>
        {folder ? (
          <QuietButton disabled={stop.isPending} onClick={() => stop.mutate()}>
            Stop saving there
          </QuietButton>
        ) : null}
      </div>
      <ActionError errors={[state.error, pick.error, stop.error]} />
    </div>
  );
}
