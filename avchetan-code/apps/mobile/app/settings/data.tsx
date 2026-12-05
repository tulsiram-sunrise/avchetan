import { BACKUPS_KEPT, loadBackupFolder } from '@avchetan/db/sqlite';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ScrollView, Text, View } from 'react-native';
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

const BACKUPS_KEY = ['native', 'backups'] as const;
const FOLDER_KEY = ['backups', 'folder'] as const;

function megabytes(bytes: number): string {
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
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
  const exported = useMutation({ mutationFn: () => exportEverything(services) });
  const newest = backups.data?.files[0];
  const waitsForKey = useBackupsWaitForKey().data === true;
  // Its hub has a key this phone wasn't given: the form under Recovery key takes it.
  const canEnterKey = useRecoveryState().data === 'enter_key';

  return (
    <ScrollView className="flex-1 bg-surface">
      <View className="gap-3 p-4">
        <Text className="text-base text-ink">Export</Text>
        <Text className="text-sm text-inkMuted">
          Saves every entry and everything organized from it as JSON, plus a CSV per table that
          opens in a spreadsheet. Keys and settings are not included. You choose the folder, for
          example Downloads.
        </Text>
        <View className="flex-row">
          <Button
            primary
            label={exported.isPending ? 'Exporting…' : 'Export everything'}
            disabled={exported.isPending}
            onPress={() => exported.mutate()}
          />
        </View>
        {exported.data ? (
          <Text accessibilityLiveRegion="polite" className="text-sm text-inkMuted">
            Saved as {exported.data}.
          </Text>
        ) : null}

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
          error={
            exported.error ??
            backup.error ??
            backups.error ??
            pick.error ??
            stop.error ??
            folderState.error
          }
        />
        <RecoveryKeySection />
      </View>
    </ScrollView>
  );
}
