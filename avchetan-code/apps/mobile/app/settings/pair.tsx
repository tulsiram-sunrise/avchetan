import { toAppError } from '@avchetan/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { Linking, ScrollView, View } from 'react-native';
import { usePair } from '../../src/queries/sync';
import { Button, Failure, Field } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';

const CODE_LIFETIME =
  'The code works once, for 10 minutes. Pairing makes this phone its own key: everything it and your hub send each other is encrypted, at home or away.';

const isOtherHub = (error: unknown) => !!error && toAppError(error).code === 'pairing_other_hub';

/**
 * The code is for another hub than the one this phone syncs with: moving sends that hub
 * everything on the phone, so it is the person's choice, never silent (Day 16 security review).
 */
function OtherHub({ pair, code }: { pair: ReturnType<typeof usePair>; code: string }) {
  return (
    <View className="gap-3">
      <Text accessibilityRole="alert" className="text-base text-ink">
        This code is for a different hub than the one this phone syncs with. Pairing with it sends
        everything on this phone to that hub.
      </Text>
      <Text className="text-sm text-inkMuted">
        Only go on if you set up a new hub yourself. If someone sent you this code, cancel.
      </Text>
      <Button
        label="Pair with the other hub"
        disabled={pair.isPending}
        onPress={() => pair.mutate({ code, otherHub: true })}
      />
      <Button primary label="Cancel" onPress={() => router.back()} />
    </View>
  );
}

/**
 * For a phone that can't scan (security spec §4): the same code, copied as text on the PC and
 * carried over by the user. It holds the hub's key, so the phone still checks the hub.
 */
function PasteCode({
  pair,
  onScan,
}: {
  pair: ReturnType<typeof usePair>;
  onScan: (() => void) | undefined;
}) {
  const [code, setCode] = useState('');
  return (
    <ScrollView className="flex-1 bg-surface" keyboardShouldPersistTaps="handled">
      <View className="gap-3 p-4">
        <Text className="text-base text-ink">
          On your PC, open Avchetan → Settings → Hub & sync → Pair a phone or PC → Copy as text.
          Send it to this phone your own way, then paste it here.
        </Text>
        <Text className="text-sm text-inkMuted">{CODE_LIFETIME}</Text>
        <Field
          label="Pairing code"
          value={code}
          onChangeText={setCode}
          placeholder="avchetan://pair?v=2&…"
          multiline
          numberOfLines={4}
        />
        <Button
          primary
          label={pair.isPending ? 'Checking the hub…' : 'Pair this phone'}
          disabled={!code.trim() || pair.isPending}
          onPress={() => pair.mutate({ code })}
        />
        {isOtherHub(pair.error) ? <OtherHub pair={pair} code={code} /> : null}
        {isOtherHub(pair.error) ? null : <Failure error={pair.error} />}
        {onScan ? <Button label="Scan the code instead" onPress={onScan} /> : null}
      </View>
    </ScrollView>
  );
}

export default function PairScreen() {
  const params = useLocalSearchParams<{ paste?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const pair = usePair();
  const [paste, setPaste] = useState(params.paste === '1');
  // The camera reports the same code many times a second; pair with the first.
  const scanned = useRef(false);
  const [scannedCode, setScannedCode] = useState('');

  if (pair.isSuccess) {
    return (
      <View className="flex-1 gap-3 bg-surface p-4">
        <Text accessibilityRole="alert" className="text-base text-ink">
          Paired with your hub. Your entries start syncing now.
        </Text>
        <Button primary label="Done" onPress={() => router.back()} />
      </View>
    );
  }

  const showPaste = () => {
    pair.reset();
    setPaste(true);
  };

  if (paste) {
    return (
      <PasteCode
        pair={pair}
        onScan={
          permission?.granted || permission?.canAskAgain
            ? () => {
                pair.reset();
                scanned.current = false;
                setPaste(false);
              }
            : undefined
        }
      />
    );
  }

  if (!permission) return null;

  if (!permission.granted) {
    return (
      <View className="flex-1 gap-3 bg-surface p-4">
        <Text className="text-base text-ink">
          To pair, Avchetan needs the camera to read the code on your PC. It's used for nothing
          else.
        </Text>
        {permission.canAskAgain ? (
          <Button primary label="Allow the camera" onPress={() => void requestPermission()} />
        ) : (
          <>
            <Text className="text-sm text-inkMuted">
              The camera is turned off for Avchetan. Turn it on in the phone's settings to scan the
              code.
            </Text>
            <Button label="Open phone settings" onPress={() => void Linking.openSettings()} />
          </>
        )}
        <Button label="Paste a code instead" onPress={showPaste} />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-surface">
      {pair.isPending || pair.isError ? (
        <View className="gap-3 p-4">
          {isOtherHub(pair.error) ? (
            <OtherHub pair={pair} code={scannedCode} />
          ) : (
            <>
              <Text className="text-base text-ink">
                {pair.isPending ? 'Checking the hub…' : "Couldn't pair."}
              </Text>
              <Failure error={pair.error} />
            </>
          )}
          {pair.isError && !isOtherHub(pair.error) ? (
            <Button
              primary
              label="Scan again"
              onPress={() => {
                scanned.current = false;
                pair.reset();
              }}
            />
          ) : null}
        </View>
      ) : (
        <>
          <Text className="px-4 pt-4 text-base text-ink">
            On your PC, open Avchetan → Settings → Hub & sync → Pair a phone or PC, and point the
            camera at the code.
          </Text>
          <Text accessibilityRole="text" className="p-4 text-sm text-inkMuted">
            {CODE_LIFETIME}
          </Text>
          <View className="px-4 pb-3">
            <Button label="Can't scan? Paste the code instead" onPress={showPaste} />
          </View>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={({ data }) => {
              if (scanned.current) return;
              scanned.current = true;
              setScannedCode(data);
              pair.mutate({ code: data });
            }}
          />
        </>
      )}
    </View>
  );
}
