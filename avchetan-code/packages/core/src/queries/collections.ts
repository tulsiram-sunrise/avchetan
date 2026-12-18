import type { ClientStore, Collection } from '@avchetan/db/sqlite';
import { firstOfMonth, type LocalDate, type LocalMonth } from '@avchetan/shared';
import { screenDurationText } from '../screen-time/day';

/**
 * Tag and project pages (docs/product/finding-and-using-data.md#2-tag-and-project-pages), shared
 * by both apps (see `queries/days.ts`). Reads include private entries: they stay on the device.
 */
const local = { includePrivate: true } as const;

/** Counts, first and last use, and number totals. */
export function collectionSummaryQuery(store: ClientStore, of: Collection, today: LocalDate) {
  const monthStart = firstOfMonth(today.slice(0, 7) as LocalMonth);
  return {
    queryKey: ['collection', of, monthStart] as const,
    queryFn: async () => {
      const summary = await store.collections.collectionSummary(store.db, {
        ...local,
        of,
        monthStart,
      });
      // A project's screen time beside its logged time (docs/product/screen-time.md#7).
      const screen =
        'projectId' in of
          ? await store.repos.screenTime.projectSeconds(store.db, of.projectId, monthStart)
          : null;
      return { ...summary, screenLine: screen ? projectScreenText(screen) : null };
    },
  };
}

/** *screen time: 6 h this month · 40 h in all*, or null with none. */
export function projectScreenText(screen: { allSec: number; sinceSec: number }): string | null {
  if (screen.allSec < 60) return null;
  const all = `${screenDurationText(screen.allSec)} in all`;
  return screen.sinceSec >= 60
    ? `screen time: ${screenDurationText(screen.sinceSec)} this month · ${all}`
    : `screen time: ${all}`;
}

/** The first `limit` entries, newest first, with what was organized from each. */
export function collectionEntriesQuery(store: ClientStore, of: Collection, limit: number) {
  return {
    queryKey: ['collection-entries', of, limit] as const,
    queryFn: async () => {
      const entries = await store.collections.collectionEntries(store.db, { ...local, of, limit });
      const extracted = await store.queries.extractedFrom(
        store.db,
        entries.map((entry) => entry.id),
      );
      return { entries, ...extracted };
    },
  };
}

export function collectionOpenTasksQuery(store: ClientStore, of: Collection, limit: number) {
  return {
    queryKey: ['collection-tasks', of, limit] as const,
    queryFn: () => store.collections.collectionOpenTasks(store.db, { ...local, of, limit }),
  };
}

/** Each entry's tags, its own and its activities' (the chips under an entry). */
export function entryTagsQuery(store: ClientStore, rawLogIds: readonly string[]) {
  return {
    queryKey: ['entry-tags', rawLogIds] as const,
    queryFn: () => store.queries.entryTagPaths(store.db, rawLogIds),
  };
}
