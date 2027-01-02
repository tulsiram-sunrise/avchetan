import { ScrollView } from 'react-native';
import { INSTALLED_VERSION } from '../../src/queries/new-version';
import { NewVersionAbout, NewVersionSwitch } from '../../src/ui/new-version';
import { Text } from '../../src/ui/text';
import { WhatYouUse } from '../../src/ui/what-you-use';

/** More → About: this app's version, a newer one, the daily check, and what you use. */
export default function AboutScreen() {
  return (
    <ScrollView className="flex-1 bg-surface" contentContainerClassName="gap-4 p-4">
      <Text className="text-base text-ink">Avchetan {INSTALLED_VERSION}</Text>
      <NewVersionAbout />
      <NewVersionSwitch />
      <WhatYouUse />
    </ScrollView>
  );
}
