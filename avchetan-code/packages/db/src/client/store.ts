import {
  type Clock,
  createMonotonicClock,
  newId as defaultNewId,
  type IdGenerator,
} from '@avchetan/shared';
import { type ApplyResult, applyRemoteChanges, type RemoteChange } from './apply-remote';
import * as collections from './collections';
import { type Conflict, conflictsRepo, currentConflicts } from './conflicts';
import { createClientDatabase, type SqliteExecutor, type Tx } from './database';
import { collectExport, type DataExport } from './export';
import {
  getSyncState,
  insertAskEntry,
  insertLlmRun,
  type NewAskEntry,
  type NewLlmRun,
  type SyncStateKey,
  setSyncState,
} from './local';
import {
  ackOutbox,
  enqueueEverything,
  listOutbox,
  type OutboxPosition,
  readOutboxRows,
  rejectOutbox,
  retryWaitingForHub,
  stuckOutboxCount,
  waitingEntries,
  waitingForHubCount,
} from './outbox';
import * as people from './people';
import { confirmRows, dropPurged, dropUnconfirmed, noticePurge, purgeStandalone } from './purge';
import * as queries from './queries';
import { activitiesRepo } from './repos/activities';
import { appIconsRepo } from './repos/app-icons';
import { categoriesRepo } from './repos/categories';
import { contextRulesRepo } from './repos/context-rules';
import { dayPlansRepo } from './repos/day-plans';
import { entitiesRepo } from './repos/entities';
import { extractionRepo } from './repos/extraction';
import { preferencesRepo } from './repos/preferences';
import { projectsRepo } from './repos/projects';
import { rawLogsRepo } from './repos/raw-logs';
import { recipesRepo } from './repos/recipes';
import { routinesRepo } from './repos/routines';
import { screenGoalsRepo } from './repos/screen-goals';
import { screenTimeRepo } from './repos/screen-time';
import { tagsRepo } from './repos/tags';
import { tasksRepo } from './repos/tasks';
import * as search from './search';
import {
  dropSetAside,
  type ReadRow,
  retrySetAside,
  type SetAsideRow,
  setAside,
  setAsideCount,
} from './set-aside';
import { markUserTransaction, type RepoDeps } from './synced';
import * as trends from './trends';
import * as usage from './usage-counts';

export type OpenClientStoreOptions = {
  executor: SqliteExecutor;
  /** Injectable for tests. */
  newId?: IdGenerator;
  /** Wall clock in epoch ms; injectable for tests. */
  wallClock?: () => number;
  /** The device ID to use when this store has none yet; a new UUIDv7 otherwise. */
  deviceId?: string;
};

/**
 * Opens the device's local store: migrates, loads (or creates) the device ID, restores the
 * monotonic clock, seeds default categories, and wires the repositories. Each app calls
 * this once from its composition root with its own SqliteExecutor.
 */
export async function openClientStore(options: OpenClientStoreOptions) {
  const wallClock = options.wallClock ?? (() => Date.now());
  const newId = options.newId ?? defaultNewId;
  const database = createClientDatabase(options.executor);

  await database.migrate(() => new Date(wallClock()).toISOString());

  let deviceId = await getSyncState(database.db, 'device_id');
  if (!deviceId) {
    const created = options.deviceId ?? newId();
    await database.write((tx) => setSyncState(tx, 'device_id', created));
    deviceId = created;
  }

  const clock: Clock = createMonotonicClock({
    restoredLast: (await getSyncState(database.db, 'clock_last')) ?? null,
    source: wallClock,
  });

  /**
   * Transaction that also persists the clock high-water mark, keeping restarts monotonic.
   * `byUser`: a person's own edit, so losing it to another device is shown (ADR-0034).
   */
  function write<T>(fn: (tx: Tx) => Promise<T>, options: { byUser?: boolean } = {}): Promise<T> {
    return database.write(async (tx) => {
      if (options.byUser) markUserTransaction(tx);
      const before = clock.lastIssued();
      const result = await fn(tx);
      const after = clock.lastIssued();
      if (after && after !== before) await setSyncState(tx, 'clock_last', after);
      return result;
    });
  }

  const deps: RepoDeps = { deviceId, clock, newId };
  const tags = tagsRepo(deps);
  const rawLogs = rawLogsRepo(deps, tags);
  const baseRepos = {
    rawLogs,
    activities: activitiesRepo(deps),
    tasks: tasksRepo(deps),
    categories: categoriesRepo(deps),
    projects: projectsRepo(deps),
    tags,
    entities: entitiesRepo(deps),
    contextRules: contextRulesRepo(deps),
    routines: routinesRepo(deps),
    screenTime: screenTimeRepo(deps),
    preferences: preferencesRepo(deps),
    appIcons: appIconsRepo(deps),
    screenGoals: screenGoalsRepo(deps),
    recipes: recipesRepo(deps),
    dayPlans: dayPlansRepo(deps),
    conflicts: conflictsRepo(deps, rawLogs),
  };
  const repos = { ...baseRepos, extraction: extractionRepo(deps, baseRepos) };

  await write((tx) => repos.categories.ensureSeeds(tx));

  return {
    db: database.db,
    deviceId,
    clock,
    write,
    repos,
    queries,
    people,
    search,
    collections,
    trends,
    usage,
    /** Edits made on two devices to show, newest first (ADR-0034). */
    conflicts: (): Promise<Conflict[]> => write((tx) => currentConflicts(tx, deviceId)),
    recordLlmRun: (run: Omit<NewLlmRun, 'id' | 'createdAt'>): Promise<void> =>
      write((tx) => insertLlmRun(tx, { ...run, id: newId(), createdAt: clock.now() })),
    /** Everything for "Export my data" (see export.ts for what is left out). */
    exportData: (): Promise<DataExport> =>
      collectExport(database.db, { exportedAt: clock.now(), deviceId }),
    recordAsk: (entry: Omit<NewAskEntry, 'id' | 'createdAt'>): Promise<void> =>
      write((tx) => insertAskEntry(tx, { ...entry, id: newId(), createdAt: clock.now() })),
    sync: {
      listOutbox: (limit?: number, after?: OutboxPosition) => listOutbox(database.db, limit, after),
      /** The current row for each pointer, by `outboxKey`: what gets pushed. */
      readOutboxRows: (entries: Parameters<typeof readOutboxRows>[1]) =>
        readOutboxRows(database.db, entries),
      ackOutbox: (entries: Parameters<typeof ackOutbox>[1]) =>
        database.write((tx) => ackOutbox(tx, entries)),
      rejectOutbox: (entries: Parameters<typeof rejectOutbox>[1]) =>
        database.write((tx) => rejectOutbox(tx, entries)),
      stuckCount: () => stuckOutboxCount(database.db),
      /** Changes waiting for the hub to be updated (R40). */
      waitingForHubCount: () => waitingForHubCount(database.db),
      /** Sends those changes again, after the hub's version changed. */
      retryWaitingForHub: () => database.write((tx) => retryWaitingForHub(tx)),
      /** Entries not yet sent, and when the oldest was queued (hub-unreachable warning). */
      waitingEntries: () => waitingEntries(database.db),
      /** Queues every row again, for a server that has none of them. */
      enqueueEverything: (): Promise<void> => write((tx) => enqueueEverything(tx, clock.now())),
      applyRemote: (changes: readonly RemoteChange[]): Promise<ApplyResult> =>
        database.write((tx) => applyRemoteChanges(tx, changes, { now: clock.now(), deviceId })),
      /**
       * One pulled page and its cursor, together: a crash can't skip or repeat part of a page.
       * Rows this app couldn't read are kept aside in the same transaction (ADR-0032).
       */
      applyPage: (
        changes: readonly RemoteChange[],
        cursor: number,
        options: { refill?: boolean; setAside?: readonly SetAsideRow[] } = {},
      ): Promise<ApplyResult> =>
        write(async (tx) => {
          const result = await applyRemoteChanges(tx, changes, {
            ...options,
            now: clock.now(),
            deviceId,
          });
          await repos.screenTime.dropDeletedFolds(
            tx,
            changes.flatMap((change) => (change.table === 'screen_buckets' ? [change.row] : [])),
          );
          await dropSetAside(tx, changes);
          if (options.setAside?.length) await setAside(tx, options.setAside, clock.now());
          await confirmRows(tx, [
            ...changes.map(({ table, row }) => ({ table, id: row.id })),
            ...(options.setAside ?? []),
          ]);
          await setSyncState(tx, 'pull_cursor', String(cursor));
          // A pull of everything resumes from here if it is interrupted (sync engine).
          if (options.refill) await setSyncState(tx, 'refill_cursor', String(cursor));
          for (const { row } of changes) clock.observe(row.updatedAt);
          return result;
        }),
      /** Applies the set-aside rows this app can read now (after an update). */
      retrySetAside: (read: ReadRow): Promise<number> => write((tx) => retrySetAside(tx, read)),
      setAsideCount: () => setAsideCount(database.db),
      /** The purge of deleted screen time (ADR-0043); each returns how many rows went. */
      dropPurged: (purgedBefore: string) => database.write((tx) => dropPurged(tx, purgedBefore)),
      purgeStandalone: () => database.write((tx) => purgeStandalone(tx, clock.now())),
      dropUnconfirmed: () => database.write((tx) => dropUnconfirmed(tx)),
      /** Whether this device missed purged deletions, and must pull everything again. */
      noticePurge: (purgedThrough: number, held: number) =>
        database.write((tx) => noticePurge(tx, purgedThrough, held)),
      /**
       * Several sync state values in one transaction, with every row queued again first when
       * `requeue` is set: moving to another server, or to the same one after its data went
       * back in time, must not stop half-way and later skip rows (sync engine, followServer).
       */
      setStates: (
        values: Partial<Record<SyncStateKey, string>>,
        options: { requeue?: boolean } = {},
      ): Promise<void> =>
        write(async (tx) => {
          if (options.requeue) await enqueueEverything(tx, clock.now());
          for (const [key, value] of Object.entries(values)) {
            await setSyncState(tx, key as SyncStateKey, value as string);
          }
        }),
      getState: (key: SyncStateKey) => getSyncState(database.db, key),
      setState: (key: SyncStateKey, value: string) =>
        database.write((tx) => setSyncState(tx, key, value)),
    },
  };
}

export type ClientStore = Awaited<ReturnType<typeof openClientStore>>;
