import { PAGES, type PageId } from '@avchetan/core';
import type { Href } from 'expo-router';

/**
 * Everything in the More tab, once: the menu shows it, its search box finds it
 * (docs/product/more-search.md) and `/open` opens it. A setting is named as its page shows it;
 * menu.test.ts fails when one is renamed on only one side.
 */

/** One setting inside a page, by its title there. */
export type MenuSetting = { name: string; words: readonly string[] };

export type MenuItem = {
  /** As in `/open`: a shared page's id, or `settings:<screen>`. */
  id: string;
  title: string;
  hint: string;
  /** Other names it answers to. */
  words: readonly string[];
  settings: readonly MenuSetting[];
} & ({ href: Href } | { link: 'guide' | 'report' });

export type MenuGroup = { title: string; items: readonly MenuItem[] };

/** Where each shared page is on the phone; null when only the PC has it. */
export const PAGE_HREFS: Record<PageId, Href | null> = {
  today: '/',
  tasks: '/tasks',
  routines: '/routines',
  people: '/people',
  review: null,
  trends: '/trends',
  'screen-time': '/screen-time',
  projects: '/projects',
  tags: '/tags',
  categories: null,
  search: '/search',
  // Settings on the phone are the More tab's list.
  settings: '/more',
};

function setting(name: string, ...words: string[]): MenuSetting {
  return { name, words };
}

function page(id: PageId, hint: string, settings: readonly MenuSetting[] = []): MenuItem {
  const { name, words } = PAGES.find((each) => each.id === id) ?? { name: id, words: [] };
  return { id, title: name, hint, words, settings, href: PAGE_HREFS[id] ?? '/more' };
}

function screen(
  id: string,
  title: string,
  hint: string,
  words: readonly string[] = [],
  settings: readonly MenuSetting[] = [],
): MenuItem {
  return { id: `settings:${id}`, title, hint, words, settings, href: `/settings/${id}` as Href };
}

/**
 * Grouped as every menu is (docs/product/new-look.md §2): Plan · People · Insights · Library ·
 * Settings, then Help. The tab bar's own tabs are listed here too, so this list always has it all.
 */
export const MENU: readonly MenuGroup[] = [
  {
    title: 'Plan',
    items: [
      page('tasks', 'What to do today, soon and some day.'),
      {
        id: 'plan-day',
        title: 'Plan my day',
        hint: 'A timetable from what you have to do and when you are free.',
        words: ['planner', 'schedule', 'timetable'],
        settings: [],
        href: '/plan-day',
      },
      page('routines', 'Chores to tick off, sleep and work hours.', [
        setting('Show day coverage in Today', 'unaccounted'),
        setting('Remind me about chores left', 'reminder', 'notification'),
        setting('Breaks in a day plan', 'planner', 'pause'),
      ]),
    ],
  },
  { title: 'People', items: [page('people', 'Who you saw, and what you promised.')] },
  {
    title: 'Insights',
    items: [
      {
        id: 'ask',
        title: 'Ask',
        hint: 'Ask about what you wrote, in your own words.',
        words: ['question', 'answers', 'chat'],
        settings: [],
        href: '/ask',
      },
      page('trends', 'Your numbers over weeks, months and a year.'),
      page('screen-time', 'Time in each app on your PC and phone, day by day.'),
    ],
  },
  {
    title: 'Library',
    items: [
      page('projects', "Each project's entries, totals and tasks."),
      page('tags', "Each tag's entries, totals and tasks."),
    ],
  },
  {
    title: 'Settings',
    items: [
      screen(
        'appearance',
        'Appearance',
        'Theme, tabs, and light or dark.',
        ['theme', 'tabs', 'dark'],
        [
          setting('Theme', 'look'),
          setting('Use a different theme on this phone'),
          setting('Tabs', 'bar', 'layout'),
          setting('Light or dark', 'mode', 'night'),
          setting('Density', 'compact', 'spacing'),
          setting('Colours', 'colors', 'accent', 'chart'),
          setting('Use different colours on this phone', 'colors'),
          setting("Follow Android's wallpaper colour", 'color', 'accent'),
        ],
      ),
      screen(
        'reminders',
        'Reminders',
        'Whether this phone rings, and at the exact minute.',
        ['reminder', 'notifications'],
        [
          setting('Ring for reminders on this device', 'notifications', 'sound'),
          setting('Ring at the exact minute', 'alarms'),
        ],
      ),
      screen(
        'ai-models',
        'AI models',
        'Choose who organizes and answers.',
        ['ai', 'models'],
        [
          setting('Who organizes your entries?', 'organizing'),
          setting('Who answers your questions?', 'ask', 'answering'),
          setting('API key', 'provider'),
          setting('Ollama address', 'server'),
        ],
      ),
      screen(
        'voice',
        'Voice',
        'Say entries instead of typing, offline.',
        [],
        [setting('Language', 'speech', 'mic', 'English', 'Hindi')],
      ),
      screen(
        'brief',
        'Daily brief',
        "When it's made, and the evening reminder.",
        [],
        [
          setting('Make a daily brief'),
          setting('Time'),
          setting('Evening reminder', 'notification'),
        ],
      ),
      screen(
        'screen-time',
        'Screen time settings',
        'Count this phone’s screen time, goals, and apps to ignore.',
        ['usage', 'ignored'],
        [
          setting('Count this phone’s screen time', 'usage'),
          setting('Goals', 'limits'),
          setting('Ignored apps', 'ignore'),
          setting('Screen time widget', 'home screen'),
        ],
      ),
      screen(
        'learned',
        'What Avchetan learned',
        'Your fixes the AI follows, and forgetting them.',
        [],
        [setting('Learn from my corrections')],
      ),
      screen('taught', 'Taught', 'Your own commands and shortcuts, made on your PC.', [
        'commands',
        'shortcuts',
        'capture',
      ]),
      screen(
        'app-lock',
        'App lock',
        'Unlock with your fingerprint, face or PIN.',
        ['lock', 'privacy'],
        [
          setting('Lock Avchetan', 'fingerprint', 'face', 'PIN'),
          setting('Lock again after leaving the app', 'timeout'),
          setting('Hide in recent apps', 'screenshots'),
        ],
      ),
      screen('private-tags', 'Private tags', 'Tags that keep an entry away from cloud AI.', [
        'private',
      ]),
      screen(
        'sync',
        'Sync',
        'Connect to your Avchetan server.',
        ['hub', 'server'],
        [
          setting('Scan pairing code', 'pair', 'QR', 'connect'),
          setting('Find my PC nearby', 'Bluetooth'),
          setting('Server address', 'hub'),
          setting('Second address', 'server', 'hub'),
          setting('Trust this home network', 'Wi-Fi', 'wifi'),
        ],
      ),
      screen(
        'data',
        'Your data',
        'Export everything, and daily backups.',
        ['export', 'backup'],
        [
          setting('Export', 'ZIP', 'download'),
          setting('Backups', 'folder'),
          setting('Recovery key'),
        ],
      ),
      screen('check', 'Setup check', "Find out why something doesn't work."),
      screen('time-zone', 'Time zone', 'Which day an entry belongs to, on this phone.'),
    ],
  },
  {
    title: 'Help',
    items: [
      {
        id: 'guide',
        title: 'User guide',
        hint: 'How to set up and use Avchetan.',
        words: ['help', 'manual'],
        settings: [],
        link: 'guide',
      },
      {
        id: 'report',
        title: 'Report a problem',
        hint: 'Opens a form on GitHub.',
        words: ['bug', 'issue', 'feedback'],
        settings: [],
        link: 'report',
      },
      screen(
        'log',
        'Log',
        'What the app did, to share with a problem report.',
        [],
        [setting('Detailed log for 1 hour')],
      ),
      screen(
        'about',
        'About',
        'Your version, checking for new ones, and what you use.',
        ['version', 'update'],
        [
          setting('Check for new versions', 'updates'),
          setting('What you use', 'usage', 'counts', 'statistics'),
          setting('Count what I use'),
        ],
      ),
      {
        id: 'setup',
        title: 'Run setup again',
        hint: 'Choose how this phone syncs and organizes.',
        words: ['welcome'],
        settings: [],
        href: '/setup',
      },
    ],
  },
];
