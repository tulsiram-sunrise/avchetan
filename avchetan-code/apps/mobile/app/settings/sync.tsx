import { describeSync } from '@avchetan/sync';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ScrollView, Switch, View } from 'react-native';
import {
  useConnection,
  useRemoveConnection,
  useSaveAddresses,
  useSyncNow,
  useSyncStatus,
} from '../../src/queries/sync';
import { FindMyPc } from '../../src/ui/find-my-pc';
import { AskFirst, Button, Failure, Field, HelpLink, SetupCheckLink } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';

function SyncStatusLine() {
  const status = useSyncStatus();
  if (!status.data) return null;
  const { text, helpCode } = describeSync(status.data);
  return (
    <Text
      accessibilityLiveRegion="polite"
      className={`text-sm ${helpCode ? 'text-danger' : 'text-inkMuted'}`}
    >
      {text}{' '}
      {helpCode ? (
        <>
          <HelpLink code={helpCode} /> · <SetupCheckLink />
        </>
      ) : null}
    </Text>
  );
}

export default function SyncScreen() {
  const connection = useConnection();
  const save = useSaveAddresses();
  const remove = useRemoveConnection();
  const syncNow = useSyncNow();
  const [home, setHome] = useState('');
  const [away, setAway] = useState('');
  const [trustLocalNetwork, setTrustLocalNetwork] = useState(false);

  const savedUrls = connection.data?.urls;
  useEffect(() => {
    if (!savedUrls) return;
    setHome(savedUrls[0] ?? '');
    setAway(savedUrls[1] ?? '');
  }, [savedUrls]);

  const connected = (savedUrls?.length ?? 0) > 0;
  const paired = connection.data?.paired ?? false;
  const ready = home.trim().length > 0;

  return (
    <ScrollView className="flex-1 bg-surface" keyboardShouldPersistTaps="handled">
      <View className="gap-3 p-4">
        <Text className="text-sm text-inkMuted">
          Connect to your Avchetan server to keep your devices in step. Without one, everything
          stays on this phone.
        </Text>
        <SyncStatusLine />
        <FindMyPc />
        <Button primary label="Scan pairing code" onPress={() => router.push('/settings/pair')} />
        {paired ? (
          <>
            <Text className="text-sm text-inkMuted">Your hub's addresses, tried in order:</Text>
            <Field
              label="Server address"
              value={home}
              onChangeText={setHome}
              placeholder="http://192.168.1.20:8787"
              keyboardType="url"
            />
            <Field
              label="Second address (optional)"
              value={away}
              onChangeText={setAway}
              placeholder="http://my-pc.tailnet.ts.net:8787"
              keyboardType="url"
            />
            <View className="flex-row items-center gap-3">
              <Switch
                accessibilityLabel="Trust this home network"
                value={trustLocalNetwork}
                onValueChange={setTrustLocalNetwork}
              />
              <Text className="flex-1 text-sm text-ink">
                Trust this home network, for an http:// address on your Wi-Fi.
              </Text>
            </View>
          </>
        ) : connected ? (
          <Text className="text-sm text-ink">
            Avchetan now gives each device its own key, so this phone pairs with your hub once more.
            Nothing is lost: entries made here wait on this phone and sync after it pairs.{' '}
            <HelpLink code="pair_again" />
          </Text>
        ) : (
          <Text className="text-sm text-inkMuted">
            A phone pairs with a code from a PC that is already paired with your hub: scan it, or
            paste it from Scan pairing code → Paste the code instead.
          </Text>
        )}
        <View className="flex-row flex-wrap gap-2">
          {paired ? (
            <Button
              primary
              label={save.isPending ? 'Saving…' : 'Save addresses'}
              disabled={!ready || save.isPending}
              onPress={() => save.mutate({ urls: [home, away], trustLocalNetwork })}
            />
          ) : null}
          {connected ? (
            <>
              <Button
                label="Sync now"
                disabled={syncNow.isPending}
                onPress={() => syncNow.mutate()}
              />
              <AskFirst
                button="Disconnect…"
                question="Stop syncing this phone? Its entries stay here, and it has to pair again to sync."
                action="Disconnect"
                disabled={remove.isPending}
                onConfirm={() => remove.mutate()}
              />
            </>
          ) : null}
        </View>
        <Failure error={save.error ?? remove.error ?? syncNow.error} />
      </View>
    </ScrollView>
  );
}
