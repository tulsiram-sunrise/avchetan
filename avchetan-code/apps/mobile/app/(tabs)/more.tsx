import { createLogger } from '@avchetan/shared';
import { type Href, router } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { openGuide, openReportProblem } from '../../src/help';
import { INSTALLED_VERSION, useNewVersion } from '../../src/queries/new-version';
import { CaptureButton } from '../../src/ui/capture-button';
import { SectionTitle } from '../../src/ui/parts';
import { Text } from '../../src/ui/text';

const log = createLogger('more');

type Item = { title: string; hint: string } & (
  | { href: Href }
  | { link: () => Promise<unknown>; failure: string }
);

/**
 * Grouped as every menu is (docs/product/new-look.md §2): Plan · People · Insights · Library ·
 * Settings, then Help. The tab bar's own tabs are listed here too, so this list always has it all.
 */
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: 'Plan',
    items: [
      { title: 'Tasks', hint: 'What to do today, soon and some day.', href: '/tasks' },
      { title: 'Routines', hint: 'Chores to tick off, sleep and work hours.', href: '/routines' },
    ],
  },
  {
    title: 'People',
    items: [{ title: 'People', hint: 'Who you saw, and what you promised.', href: '/people' }],
  },
  {
    title: 'Insights',
    items: [
      { title: 'Trends', hint: 'Your numbers over weeks, months and a year.', href: '/trends' },
      {
        title: 'Screen time',
        hint: 'Time in each app on your PC and phone, day by day.',
        href: '/screen-time',
      },
    ],
  },
  {
    title: 'Library',
    items: [
      { title: 'Projects', hint: "Each project's entries, totals and tasks.", href: '/projects' },
      { title: 'Tags', hint: "Each tag's entries, totals and tasks.", href: '/tags' },
    ],
  },
  {
    title: 'Settings',
    items: [
      {
        title: 'Appearance',
        hint: 'Theme, tabs, and light or dark.',
        href: '/settings/appearance',
      },
      {
        title: 'Reminders',
        hint: 'Whether this phone rings, and at the exact minute.',
        href: '/settings/reminders',
      },
      {
        title: 'AI models',
        hint: 'Choose who organizes and answers.',
        href: '/settings/ai-models',
      },
      { title: 'Voice', hint: 'Say entries instead of typing, offline.', href: '/settings/voice' },
      {
        title: 'Daily brief',
        hint: "When it's made, and the evening reminder.",
        href: '/settings/brief',
      },
      {
        title: 'Screen time settings',
        hint: 'Count this phone’s screen time, goals, and apps to ignore.',
        href: '/settings/screen-time',
      },
      {
        title: 'What Avchetan learned',
        hint: 'Your fixes the AI follows, and forgetting them.',
        href: '/settings/learned',
      },
      {
        title: 'Taught',
        hint: 'Your own commands and shortcuts, made on your PC.',
        href: '/settings/taught',
      },
      {
        title: 'App lock',
        hint: 'Unlock with your fingerprint, face or PIN.',
        href: '/settings/app-lock',
      },
      {
        title: 'Private tags',
        hint: 'Tags that keep an entry away from cloud AI.',
        href: '/settings/private-tags',
      },
      { title: 'Sync', hint: 'Connect to your Avchetan server.', href: '/settings/sync' },
      { title: 'Your data', hint: 'Export everything, and daily backups.', href: '/settings/data' },
      {
        title: 'Setup check',
        hint: "Find out why something doesn't work.",
        href: '/settings/check',
      },
      {
        title: 'Time zone',
        hint: 'Which day an entry belongs to, on this phone.',
        href: '/settings/time-zone',
      },
    ],
  },
  {
    title: 'Help',
    items: [
      {
        title: 'User guide',
        hint: 'How to set up and use Avchetan.',
        link: openGuide,
        failure: 'could not open the guide',
      },
      {
        title: 'Report a problem',
        hint: 'Opens a form on GitHub.',
        link: openReportProblem,
        failure: 'could not open the issue form',
      },
      {
        title: 'Log',
        hint: 'What the app did, to share with a problem report.',
        href: '/settings/log',
      },
      {
        title: 'About',
        hint: 'Your version, and checking for new ones.',
        href: '/settings/about',
      },
      {
        title: 'Run setup again',
        hint: 'Choose how this phone syncs and organizes.',
        href: '/setup',
      },
    ],
  },
];

export default function MoreScreen() {
  const newer = useNewVersion().data;
  return (
    <View className="flex-1 bg-surface">
      {/* Room at the end so the last rows scroll clear of the + button. */}
      <ScrollView contentContainerClassName="pb-24">
        {GROUPS.map((group) => (
          <View key={group.title}>
            <SectionTitle title={group.title} />
            {group.items.map((item) => (
              <Pressable
                key={item.title}
                accessibilityRole={'href' in item ? 'button' : 'link'}
                className="border-b border-line bg-surfaceRaised p-4"
                onPress={() => {
                  if ('href' in item) router.push(item.href);
                  else void item.link().catch(() => log.warn(item.failure));
                }}
              >
                <Text className="text-base text-ink">{item.title}</Text>
                <Text className="text-sm text-inkMuted">{item.hint}</Text>
              </Pressable>
            ))}
          </View>
        ))}
        <Text className="p-4 text-sm text-inkMuted">
          Avchetan {INSTALLED_VERSION}
          {newer ? `. ${newer.version} is out: see About.` : ''}
        </Text>
      </ScrollView>
      <CaptureButton />
    </View>
  );
}
