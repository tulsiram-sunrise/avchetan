import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect } from 'react';
import { BackHandler, ScrollView, View } from 'react-native';
import {
  useMarkRecoveryKeySaved,
  useNewRecoveryKey,
  useRecoveryState,
} from '../src/queries/recovery-key';
import { Button, Failure } from '../src/ui/parts';
import { KeyWithActions, RecoveryGuideLink } from '../src/ui/recovery-key';
import { Text } from '../src/ui/text';

/**
 * Shown once, on the phone that made the key (decided 2026-12-04, ADR-0036): the app goes on
 * only after *I've saved it*, so Back does nothing here.
 */
export default function RecoveryKeyScreen() {
  const state = useRecoveryState();
  const showOnce = state.data === 'show_once';
  const key = useNewRecoveryKey(showOnce);
  const saved = useMarkRecoveryKeySaved();

  // Opened by a link (avchetan://recovery-key) when there's nothing to show once: the key is
  // shown only from Your data, after the phone's lock.
  useEffect(() => {
    if (state.data !== undefined && !showOnce) router.replace('/');
  }, [state.data, showOnce]);

  // Only while this screen shows: a screen left in the stack must not keep blocking back.
  useFocusEffect(
    useCallback(() => {
      const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
      return () => subscription.remove();
    }, []),
  );

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
      <Text accessibilityRole="header" className="text-lg font-semibold text-ink">
        Your recovery key
      </Text>
      <Text className="text-sm text-ink">
        This key opens your encrypted backups and exports if this phone is lost or replaced. Your
        other devices get the same key when they pair. Save it as a file somewhere other than this
        phone (a password manager, a drive, or printed and put away). Anyone who has it can open
        your backups.
      </Text>
      {key.data ? <KeyWithActions recoveryKey={key.data} /> : null}
      <Text className="text-sm text-inkMuted">
        You can see it again in More → Your data, after your fingerprint or screen lock.
      </Text>
      <RecoveryGuideLink />
      <View className="flex-row">
        <Button
          primary
          label="I've saved it"
          disabled={!key.data || saved.isPending}
          onPress={() => saved.mutate(undefined, { onSuccess: () => router.dismissTo('/') })}
        />
      </View>
      <Failure error={key.error ?? saved.error} />
    </ScrollView>
  );
}
