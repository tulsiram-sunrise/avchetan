import { createLogger } from '@avchetan/shared';
import { Switch, View } from 'react-native';
import { openGuidePage, openLink } from '../help';
import {
  useHideNewVersion,
  useNewVersion,
  useNewVersionCheck,
  useSetNewVersionCheck,
} from '../queries/new-version';
import { Button, Failure } from './parts';
import { Text } from './text';

const log = createLogger('updates');

function VersionButtons(props: { version: string; url: string; onHide?: () => void }) {
  const open = (opening: Promise<void>) =>
    void opening.catch(() => log.warn('could not open a link'));
  return (
    <View className="flex-row flex-wrap gap-2">
      <Button
        label="Download"
        accessibilityLabel={`Download Avchetan ${props.version}, opens GitHub`}
        onPress={() => open(openLink(props.url))}
      />
      <Button
        label="How to update"
        onPress={() => open(openGuidePage('install-and-update#update'))}
      />
      {props.onHide ? (
        <Button
          label="Not now"
          accessibilityLabel={`Not now, hide Avchetan ${props.version}`}
          onPress={props.onHide}
        />
      ) : null}
    </View>
  );
}

/** A quiet notice at the top of Today, until **Not now** (docs/product/phone-screen-time.md §7). */
export function NewVersionLine() {
  const found = useNewVersion().data;
  const hide = useHideNewVersion();
  if (!found || found.hidden) return null;
  return (
    <View className="mx-4 mt-3 gap-2">
      <Text className="text-sm text-inkMuted">Avchetan {found.version} is out.</Text>
      <VersionButtons
        version={found.version}
        url={found.url}
        onHide={() => hide.mutate(found.version)}
      />
      <Failure error={hide.error} />
    </View>
  );
}

/** On More → About, also after **Not now**. */
export function NewVersionAbout() {
  const found = useNewVersion().data;
  if (!found) return null;
  return (
    <View className="gap-2">
      <Text className="text-sm text-ink">Avchetan {found.version} is out.</Text>
      <VersionButtons version={found.version} url={found.url} />
    </View>
  );
}

/** On by default; on More → About and in setup. */
export function NewVersionSwitch() {
  const setting = useNewVersionCheck();
  const change = useSetNewVersionCheck();
  return (
    <View className="gap-2">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-base text-ink">Check for new versions</Text>
          <Text className="text-sm text-inkMuted">
            Once a day, asks GitHub for the latest version number and sends nothing about you.
            Nothing is downloaded.
          </Text>
        </View>
        <Switch
          accessibilityLabel="Check for new versions"
          value={(change.isPending ? change.variables : setting.data) ?? true}
          disabled={!setting.isSuccess || change.isPending}
          onValueChange={(on) => change.mutate(on)}
        />
      </View>
      <Failure error={change.error} />
    </View>
  );
}
