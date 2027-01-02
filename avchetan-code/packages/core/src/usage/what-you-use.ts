import type { ClientStore, RowUsage } from '@avchetan/db/sqlite';
import { addDays, type LocalDate, type TimeZone } from '@avchetan/shared';
import type { AppPlatformName } from '../commands/pages';
import type { CommandName } from '../commands/registry';
import { type UsageLabel, usageCommands, usagePages } from './names';

/** The days *What you use* shows, today included. */
export const USAGE_SHOWN_DAYS = 30;

export type UsageRow = { label: string; count: number };
export type UsageSection = {
  title: string;
  rows: UsageRow[];
  /** What wasn't used at all, by name. */
  unused: string[];
};

const ENTRY_ROWS = {
  pc: [
    ['desktop_text', 'Typed'],
    ['desktop_voice', 'By voice'],
  ],
  phone: [
    ['mobile_text', 'Typed'],
    ['mobile_voice', 'By voice'],
    ['mobile_widget', 'From the widget'],
    ['mobile_share', 'Shared from another app'],
  ],
} as const;

/** The used ones, most used first, and the names of the rest. */
function counted(title: string, labels: UsageLabel[], counts: Map<string, number>): UsageSection {
  const rows = labels.map(({ name, label }) => ({ label, count: counts.get(name) ?? 0 }));
  return {
    title,
    rows: rows.filter((row) => row.count > 0).sort((a, b) => b.count - a.count),
    unused: rows.filter((row) => row.count === 0).map((row) => row.label),
  };
}

function rowSections(platform: AppPlatformName, used: RowUsage): UsageSection[] {
  return [
    {
      title: 'Entries',
      rows: ENTRY_ROWS[platform].map(([source, label]) => ({
        label,
        count: used.entries[source] ?? 0,
      })),
      unused: [],
    },
    {
      title: 'Planning and asking',
      rows: [
        { label: 'Days planned', count: used.plans },
        { label: 'Routines ticked', count: used.routinesTicked },
        { label: 'Questions asked', count: used.questions },
      ],
      unused: [],
    },
  ];
}

/**
 * *What you use* (docs/product/simpler-v0.13.0.md §9): what this device did in the last 30 days,
 * the same on both apps. It only reads this device's database.
 */
export async function whatYouUse(options: {
  store: ClientStore;
  today: LocalDate;
  timeZone: TimeZone;
  platform: AppPlatformName;
  /** The commands this app has; all of them when left out. */
  commands?: readonly CommandName[];
}): Promise<UsageSection[]> {
  const { store, today, timeZone, platform, commands } = options;
  const from = addDays(today, 1 - USAGE_SHOWN_DAYS);
  const { deviceId, db, usage } = store;
  const used = await usage.rowUsage(db, { deviceId, from, to: today, timeZone });
  const counts = await usage.usageSince(db, from);
  return [
    ...rowSections(platform, used),
    counted('Pages opened', usagePages(platform), counts),
    counted('Commands used', usageCommands(commands), counts),
    {
      title: 'Set up now, on all your devices',
      rows: [
        { label: 'Screen time goals', count: used.goals },
        { label: 'Your own commands', count: used.commands },
        { label: 'Your own shortcuts', count: used.shortcuts },
      ],
      unused: [],
    },
  ];
}
