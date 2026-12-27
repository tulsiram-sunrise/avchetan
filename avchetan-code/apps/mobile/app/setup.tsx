import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { useSaveAnalysisMode, useSaveExtractionMode } from '../src/queries/ai-models';
import { useChangeAppLock, useDeviceLockAvailable } from '../src/queries/app-lock';
import { UPDATES_KEY } from '../src/queries/new-version';
import { recoveryStateQuery } from '../src/queries/recovery-key';
import { useConnection } from '../src/queries/sync';
import { unlockMessage, useAppLock } from '../src/services/app-lock';
import { finishSetup, type SetupMode } from '../src/services/first-run';
import { useServices } from '../src/services-context';
import { ChooseLook } from '../src/ui/choose-look';
import { NewVersionSwitch } from '../src/ui/new-version';
import { Button, Failure } from '../src/ui/parts';
import { Text } from '../src/ui/text';

function Choice(props: { title: string; consequence: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={props.onPress}
      className="gap-1 rounded-lg border border-line p-4 active:bg-surfaceRaised"
    >
      <Text className="text-base font-medium text-ink">{props.title}</Text>
      <Text className="text-sm text-inkMuted">{props.consequence}</Text>
    </Pressable>
  );
}

/** The optional app lock step, when the phone has a lock to use (docs/product/app-lock.md). */
function LockOffer() {
  const settings = useAppLock((state) => state.settings);
  const available = useDeviceLockAvailable();
  const change = useChangeAppLock();
  if (available.data !== true) return null;
  if (settings.enabled)
    return <Text className="text-sm text-inkMuted">🔒 The app lock is on.</Text>;
  const message = unlockMessage(change.data ?? null);
  return (
    <View className="gap-2 rounded-lg border border-line p-4">
      <Text className="text-base font-medium text-ink">
        Lock Avchetan with your fingerprint, face or PIN?
      </Text>
      <Text className="text-sm text-inkMuted">
        Optional. Writing from the widget still works while it’s locked. You can change this later
        under More → App lock.
      </Text>
      <Button
        label="Turn on the app lock"
        disabled={change.isPending}
        onPress={() => change.mutate({ ...settings, enabled: true })}
      />
      {message ? <Text className="text-sm text-danger">{message}</Text> : null}
      <Failure error={change.error} />
    </View>
  );
}

/** The first-run screen (docs/conventions/onboarding-and-user-docs.md#onboarding-rules). */
export default function SetupScreen() {
  const { store } = useServices();
  const connection = useConnection();
  const [mode, setMode] = useState<SetupMode | null>(null);
  const [looked, setLooked] = useState(false);
  const queryClient = useQueryClient();
  // Setup is done, so the day's check for a new version may run.
  const allowUpdateCheck = () => void queryClient.invalidateQueries({ queryKey: UPDATES_KEY });
  const saveExtraction = useSaveExtractionMode();
  const saveAnalysis = useSaveAnalysisMode();
  const finish = useMutation({
    mutationFn: async (chosen: SetupMode | null) => finishSetup(store, chosen),
  });
  const delegate = useMutation({
    mutationFn: async () => {
      await saveExtraction.mutateAsync('delegate');
      await saveAnalysis.mutateAsync('hub');
      await finishSetup(store, 'connect');
    },
    onSuccess: () => {
      allowUpdateCheck();
      router.replace('/');
    },
  });

  const paired = connection.data?.paired ?? false;
  const done = (chosen: SetupMode | null, next: '/' | '/settings/ai-models') =>
    finish.mutate(chosen, {
      onSuccess: () => {
        // A phone on its own makes its recovery key now; Days shows it once (ADR-0036).
        void queryClient.invalidateQueries({ queryKey: recoveryStateQuery });
        allowUpdateCheck();
        router.replace(next);
      },
    });

  if (!looked) return <ChooseLook onNext={() => setLooked(true)} />;

  if (mode === 'connect') {
    return (
      <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
        {paired ? (
          <>
            <Text className="text-lg font-semibold text-ink">Your phone is paired</Text>
            <Text className="text-sm text-inkMuted">
              Let your hub organize your entries and answer your questions with its AI. The phone
              then needs no AI key, and with AI on your PC nothing leaves your home.
            </Text>
            <Button
              primary
              label="Use the hub’s AI (recommended)"
              disabled={delegate.isPending}
              onPress={() => delegate.mutate()}
            />
            <Button
              label="Use an AI provider on this phone instead"
              onPress={() => done('connect', '/settings/ai-models')}
            />
          </>
        ) : (
          <>
            <Text className="text-lg font-semibold text-ink">Connect to your hub or server</Text>
            <Text className="text-sm text-inkMuted">
              On your PC, open Avchetan’s Settings and click Pair a phone or PC, then scan the code
              it shows.
            </Text>
            <Button
              primary
              label="Scan the pairing code"
              onPress={() => router.push('/settings/pair')}
            />
            <Button
              label="Paste a code instead"
              onPress={() => router.push('/settings/pair?paste=1')}
            />
          </>
        )}
        <Button label="Back" onPress={() => setMode(null)} />
        <Failure error={delegate.error ?? finish.error} />
      </ScrollView>
    );
  }

  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
      <View className="gap-1">
        <Text className="text-lg font-semibold text-ink">Welcome to Avchetan</Text>
        <Text className="text-sm text-inkMuted">
          How do you want to use it? You can change this later under More.
        </Text>
      </View>
      <Choice
        title="Connect to my hub or server"
        consequence="Your phone syncs with Avchetan on your PC, or a cloud server you set up."
        onPress={() => setMode('connect')}
      />
      <Choice
        title="Just this phone"
        consequence="Your entries stay on this phone. You choose an AI provider to organize them."
        onPress={() => done('standalone', '/settings/ai-models')}
      />
      <Button label="Skip, I’ll do it later" onPress={() => done(null, '/')} />
      <Failure error={finish.error} />
      <LockOffer />
      <NewVersionSwitch />
    </ScrollView>
  );
}
