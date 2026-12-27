import { ScrollView } from 'react-native';
import { INSTALLED_VERSION } from '../../src/queries/new-version';
import { NewVersionAbout, NewVersionSwitch } from '../../src/ui/new-version';
import { Text } from '../../src/ui/text';

/** More → About: this app's version, a newer one, and the daily check. */
export default function AboutScreen() {
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
      <Text className="text-base text-ink">Avchetan {INSTALLED_VERSION}</Text>
      <NewVersionAbout />
      <NewVersionSwitch />
    </ScrollView>
  );
}
