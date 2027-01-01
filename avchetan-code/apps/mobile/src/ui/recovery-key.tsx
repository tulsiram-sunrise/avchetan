import { localDate } from '@avchetan/shared';
import { groupRecoveryKey, type RecoveryKey, recoveryKeyFileText } from '@avchetan/sync';
import { router } from 'expo-router';
import { usePreventScreenCapture } from 'expo-screen-capture';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { openGuidePage } from '../help';
import { useDeviceLockAvailable } from '../queries/app-lock';
import {
  useEnterRecoveryKey,
  useRecoveryState,
  useSaveRecoveryKeyFile,
  useShowRecoveryKey,
} from '../queries/recovery-key';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';
import { usePalette } from '../theme/theme';
import { Button, Failure, Field } from './parts';
import { Text } from './text';

export function RecoveryGuideLink() {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={() => void openGuidePage('backup-and-restore#your-recovery-key')}
    >
      <Text className="text-sm text-accent underline">About the recovery key</Text>
    </Pressable>
  );
}

/**
 * The key in groups of five, selectable so a long press copies it, and Save as a file. The
 * phone has no private clipboard, so the screen leads with saving the file.
 */
export function KeyWithActions({ recoveryKey }: { recoveryKey: RecoveryKey }) {
  // No screenshot, screen recording or recent-apps picture of the key while it is on screen.
  usePreventScreenCapture('recovery-key');
  const { store } = useServices();
  const save = useSaveRecoveryKeyFile();
  const { head, groups } = groupRecoveryKey(recoveryKey);
  // Read aloud a group at a time rather than as one long word.
  const spoken = `Recovery key: ${head}, then ${groups.join(', ')}`;

  return (
    <View className="gap-3">
      <View
        accessible
        accessibilityLabel={spoken}
        className="rounded-lg border border-line bg-surfaceRaised p-4"
      >
        <Text selectable className="font-mono text-base leading-7 tracking-wider text-ink">
          {head}
          {'\n'}
          {groups.join(' ')}
        </Text>
      </View>
      <View className="flex-row">
        <Button
          label={save.isPending ? 'Saving…' : 'Save as a file'}
          disabled={save.isPending}
          onPress={() =>
            save.mutate(
              recoveryKeyFileText(recoveryKey, localDate(store.clock.now(), appTimeZone())),
            )
          }
        />
      </View>
      {save.data ? (
        <Text accessibilityLiveRegion="polite" className="text-sm text-inkMuted">
          Saved as {save.data}.
        </Text>
      ) : null}
      <Failure error={save.error} />
    </View>
  );
}

function EnterRecoveryKey() {
  const enter = useEnterRecoveryKey();
  const [text, setText] = useState('');

  return (
    <View className="gap-3">
      <Text className="text-sm text-ink">
        Your hub has a recovery key this phone doesn't have yet. Open Settings → Your data on a PC
        that has it, or the file you saved, and type or paste it here.
      </Text>
      <Field
        label="Recovery key"
        value={text}
        onChangeText={setText}
        multiline
        autoComplete="off"
        className="rounded-lg border border-line bg-surfaceRaised px-3 py-2 font-mono text-sm text-ink"
      />
      <View className="flex-row">
        <Button
          primary
          label="Use this key"
          disabled={enter.isPending || text.trim() === ''}
          onPress={() => enter.mutate(text, { onSuccess: () => setText('') })}
        />
      </View>
      <Failure error={enter.error} />
    </View>
  );
}

/** Your data → Recovery key. */
export function RecoveryKeySection() {
  const state = useRecoveryState();
  const show = useShowRecoveryKey();
  const lock = useDeviceLockAvailable();
  const shown = show.data?.kind === 'shown' ? show.data.key : null;

  return (
    <View className="gap-3">
      <Text className="pt-4 text-base text-ink">Recovery key</Text>
      {state.data === 'enter_key' ? <EnterRecoveryKey /> : null}
      {state.data === 'none' ? (
        <Text className="text-sm text-inkMuted">
          This phone gets your recovery key when it pairs with your hub.
        </Text>
      ) : null}
      {state.data === 'ready' || state.data === 'show_once' ? (
        <>
          <Text className="text-sm text-inkMuted">
            It opens your encrypted backups and exports on a new device.
          </Text>
          {shown ? (
            <>
              <KeyWithActions recoveryKey={shown} />
              <View className="flex-row">
                <Button label="Hide the key" onPress={() => show.reset()} />
              </View>
            </>
          ) : (
            <View className="flex-row">
              <Button
                label="Show recovery key"
                disabled={show.isPending}
                onPress={() => show.mutate()}
              />
            </View>
          )}
          {show.data?.kind === 'refused' ? (
            <Text accessibilityLiveRegion="polite" className="text-sm text-inkMuted">
              The phone didn't confirm it's you, so the key stays hidden.
            </Text>
          ) : null}
          {lock.data === false && !shown ? (
            <Text className="text-sm text-inkMuted">
              Set a screen lock on this phone so only you can see the key here.
            </Text>
          ) : null}
        </>
      ) : null}
      <RecoveryGuideLink />
      <Failure error={state.error ?? show.error} />
    </View>
  );
}

/**
 * On Days, while there is something to do about the key: save the one this phone made (shown
 * from here rather than over the first entry, ADR-0036), or enter the one the hub has.
 */
export function RecoveryKeyBanner() {
  const state = useRecoveryState();
  const palette = usePalette();
  if (state.data !== 'enter_key' && state.data !== 'show_once') return null;
  const fresh = state.data === 'show_once';
  return (
    <View
      accessibilityRole="alert"
      className="mx-4 mb-2 gap-2 rounded-lg p-3"
      // NativeWind drops the opacity of a theme colour (bg-warn/15 draws nothing on Android).
      style={{ backgroundColor: `${palette.warn}26` }}
    >
      <Text className="text-sm font-medium text-ink">
        {fresh ? 'Save your recovery key' : 'Enter your recovery key on this phone'}
      </Text>
      <Text className="text-sm text-inkMuted">
        {fresh
          ? 'It opens your backups if this phone is lost. It takes a minute: save it somewhere other than this phone.'
          : "Your hub has a recovery key this phone doesn't have yet. Until you enter it, this phone can't make encrypted backups."}
      </Text>
      <View className="flex-row">
        <Button
          label={fresh ? 'Save recovery key' : 'Enter recovery key'}
          onPress={() => router.push(fresh ? '/recovery-key' : '/settings/data')}
        />
      </View>
    </View>
  );
}
