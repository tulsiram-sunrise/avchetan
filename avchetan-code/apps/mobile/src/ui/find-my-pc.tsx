import { toAppError } from '@avchetan/shared';
import { useMutation } from '@tanstack/react-query';
import { Linking, View } from 'react-native';
import {
  allowNearby,
  canListenNearby,
  isBluetoothOn,
  listenNearby,
} from '../../modules/hub-nearby';
import { useConnection } from '../queries/sync';
import { findMyPc, findText, type NearbyRadio } from '../services/find-my-pc';
import { useServices } from '../services-context';
import { Button, Failure, HelpLink } from './parts';
import { Text } from './text';

const radio: NearbyRadio = { isOn: isBluetoothOn, allow: allowNearby, listen: listenNearby };

/**
 * **Find my PC nearby** (docs/product/screen-time-goals.md §4), on the Sync screen and where the
 * hub can't be reached. Only on a paired phone with Android 12 or newer, and only for a hub on
 * the person's own network: a cloud server is never nearby.
 */
export function FindMyPc() {
  const { store, platform, sync } = useServices();
  const connection = useConnection();
  const find = useMutation({
    mutationFn: () => findMyPc({ store, fetch: platform.fetch, secrets: platform.secrets, radio }),
    onSuccess: ({ state }) => {
      if (state === 'found') void sync.syncNow();
    },
  });
  const { urls = [], paired = false } = connection.data ?? {};
  if (!paired || !urls.some((url) => url.startsWith('http://')) || !canListenNearby()) return null;
  const said = find.data ? findText(find.data) : null;
  const refused = find.error ? toAppError(find.error).code === 'nearby_not_allowed' : false;
  return (
    <View className="gap-2">
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={find.isPending ? 'Looking for your PC…' : 'Find my PC nearby'}
          disabled={find.isPending}
          onPress={() => find.mutate()}
        />
        {refused ? (
          <Button label="Open phone settings" onPress={() => void Linking.openSettings()} />
        ) : null}
      </View>
      {said ? (
        <Text accessibilityLiveRegion="polite" className="text-sm text-ink">
          {said.text} {said.help ? <HelpLink code={said.help} /> : null}
        </Text>
      ) : null}
      <Failure error={find.error} />
    </View>
  );
}
