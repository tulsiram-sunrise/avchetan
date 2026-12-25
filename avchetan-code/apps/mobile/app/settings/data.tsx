import { BACKUPS_KEPT, type ExportKind, loadBackupFolder } from '@avchetan/db/sqlite';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import { useBackupsWaitForKey, useRecoveryState } from '../../src/queries/recovery-key';
import {
  backUpNow,
  exportEverything,
  pickBackupFolder,
  stopBackupFolder,
} from '../../src/services/data';
import { useServices } from '../../src/services-context';
import { Button, Failure, HelpLink } from '../../src/ui/parts';
import { RecoveryKeySection } from '../../src/ui/recovery-key';
import { Text } from '../../src/ui/text';

const BACKUPS_KEY = ['native', 'backups'] as const;
const FOLDER_KEY = ['backups', 'folder'] as const;

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

/**
 * "Export everything" asks each time (security spec §12): an AES-256 ZIP locked with the recovery
 * key, the default, or the plain files after a one-line warning.
 */
function ExportSection() {
  const services = useServices();
  const [step, setStep] = useState<'closed' | 'choose' | 'plain'>('closed');
  const state = useRecoveryState().data;
  const hasKey = state === 'ready' || state === 'show_once';
  const exported = useMutation({
    mutationFn: (kind: ExportKind) => exportEverything(services, kind),
    onSuccess: (name) => {
      if (name) setStep('closed');
    },
  });
  const start = (kind: ExportKind) => {
    exported.reset();
    exported.mutate(kind);
  };

  return (
    <>
      <Text className="text-base text-ink">Export</Text>
      <Text className="text-sm text-inkMuted">
        Saves every entry and everything organized from it as JSON, plus a CSV per table that opens
        in a spreadsheet. Keys and settings are not included. You choose the folder, for example
        Downloads.
      </Text>
      <View className="flex-row">
        <Button
          primary
          label={exported.isPending ? 'Exporting…' : 'Export everything'}
          disabled={exported.isPending}
          onPress={() => setStep(step === 'closed' ? 'choose' : 'closed')}
        />
      </View>
      {step === 'choose' ? (
        <View className="gap-2 rounded-lg border border-line p-3">
          <Text className="text-sm text-inkMuted">
            Encrypted makes one ZIP that opens with your recovery key as its password, in an app
            that reads AES ZIPs (on a PC, 7-Zip).
          </Text>
          {hasKey ? null : (
            <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
              Encrypted exports need your recovery key.{' '}
              {state === 'enter_key'
                ? 'Enter it under Recovery key below.'
                : 'This phone gets it when it pairs with your hub.'}{' '}
              <HelpLink code="export_needs_recovery_key" />
            </Text>
          )}
          <View className="flex-row flex-wrap gap-2">
            <Button
              primary
              label="Encrypted ZIP (recommended)"
              disabled={!hasKey || exported.isPending}
              onPress={() => start('encrypted')}
            />
            <Button
              label="Plain files…"
              disabled={exported.isPending}
              onPress={() => setStep('plain')}
            />
          </View>
        </View>
      ) : step === 'plain' ? (
        <View className="gap-2 rounded-lg border border-line p-3">
          <Text accessibilityLiveRegion="assertive" className="text-sm text-danger">
            Plain files aren't encrypted: anyone who gets the folder can read everything in it.
          </Text>
          <View className="flex-row flex-wrap gap-2">
            <Button
              label="Export plain files"
              disabled={exported.isPending}
              onPress={() => start('plain')}
            />
            <Button label="Back" disabled={exported.isPending} onPress={() => setStep('choose')} />
          </View>
        </View>
      ) : null}
      {exported.data ? (
        <Text accessibilityLiveRegion="polite" className="text-sm text-inkMuted">
          Saved as {exported.data}.
          {exported.variables === 'encrypted'
            ? ' Its password is your recovery key, exactly as in the file you saved.'
            : null}
        </Text>
      ) : null}
      <Failure error={exported.error} />
    </>
  );
}

/** Export everything, and the daily backups (docs/user-guide/backup-and-restore.md). */
export default function DataScreen() {
  const services = useServices();
  const queryClient = useQueryClient();
  const backups = useQuery({
    queryKey: BACKUPS_KEY,
    queryFn: () => services.platform.files.listBackups(),
  });
  const folderState = useQuery({
    queryKey: FOLDER_KEY,
    queryFn: () => loadBackupFolder(services.store),
  });
  const refreshFolder = () => queryClient.invalidateQueries({ queryKey: FOLDER_KEY });
  const backup = useMutation({
    mutationFn: () => backUpNow(services),
    onSuccess: (list) => queryClient.setQueryData(BACKUPS_KEY, list),
    onSettled: refreshFolder,
  });
  const pick = useMutation({
    mutationFn: () => pickBackupFolder(services),
    onSuccess: (list) => {
      if (list) queryClient.setQueryData(BACKUPS_KEY, list);
    },
    onSettled: refreshFolder,
  });
  const stop = useMutation({
    mutationFn: () => stopBackupFolder(services),
    onSettled: refreshFolder,
  });
  const folder = folderState.data?.folder;
  const folderProblem = folderState.data?.problem;
  const newest = backups.data?.files[0];
  const waitsForKey = useBackupsWaitForKey().data === true;
  // Its hub has a key this phone wasn't given: the form under Recovery key takes it.
  const canEnterKey = useRecoveryState().data === 'enter_key';

  return (
    <ScrollView className="flex-1 bg-surface">
      <View className="gap-3 p-4">
        <ExportSection />

        <Text className="pt-4 text-base text-ink">Backups</Text>
        <Text className="text-sm text-inkMuted">
          An encrypted copy of this phone's database is made every day you open the app; the last{' '}
          {BACKUPS_KEPT} are kept, inside the app's private storage. If you uninstall the app they
          go with it, so also save them to a folder outside the app.
        </Text>
        <Text className="text-sm text-ink">
          {newest
            ? `Latest: ${newest.name} (${megabytes(newest.sizeBytes)})`
            : backups.isSuccess
              ? 'No backup yet.'
              : ' '}
        </Text>
        {waitsForKey ? (
          <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
            Backups wait for your recovery key.{' '}
            {canEnterKey
              ? 'Enter it under Recovery key below.'
              : 'This phone gets it when it pairs with your hub.'}{' '}
            <HelpLink code="backup_needs_recovery_key" />
          </Text>
        ) : null}
        <View className="flex-row">
          <Button
            label={backup.isPending ? 'Backing up…' : 'Back up now'}
            disabled={backup.isPending}
            onPress={() => backup.mutate()}
          />
        </View>
        <Text className="text-sm text-inkMuted">
          {folder
            ? `Also saved to ${folder.name}; the last ${BACKUPS_KEPT} copies are kept there.`
            : 'Also save the encrypted copies to a folder of your choice, such as Documents or a Google Drive folder.'}
        </Text>
        {folderProblem === 'backup_folder_missing' ? (
          <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
            That folder can't be reached any more. Choose it again, or choose another folder.{' '}
            <HelpLink code="backup_folder_missing" />
          </Text>
        ) : folderProblem === 'backup_folder_failed' ? (
          <Text accessibilityLiveRegion="polite" className="text-sm text-danger">
            The last copy couldn't be saved there. Check the phone has space, then tap Back up now.{' '}
            <HelpLink code="backup_folder_failed" />
          </Text>
        ) : null}
        <View className="flex-row flex-wrap gap-2">
          <Button
            label={folder ? 'Choose another folder' : 'Also save backups to…'}
            disabled={pick.isPending}
            onPress={() => pick.mutate()}
          />
          {folder ? (
            <Button
              label="Stop saving there"
              disabled={stop.isPending}
              onPress={() => stop.mutate()}
            />
          ) : null}
        </View>
        <Failure
          error={backup.error ?? backups.error ?? pick.error ?? stop.error ?? folderState.error}
        />
        <RecoveryKeySection />
      </View>
    </ScrollView>
  );
}
