import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { askHistory, llmRuns, syncState } from '../schema/sqlite/tables';
import type { ClientDb, Tx } from './database';
import { defineSetting } from './settings';

/** Keys in `sync_state` (client-local; never synced). */
export type SyncStateKey =
  | 'device_id'
  | 'clock_last'
  | 'pull_cursor'
  /** The server this device last synced with. */
  | 'server_id'
  /**
   * The server this device expects at its saved addresses: the one in the pairing code, or the
   * first that answered after the addresses were typed in. Another one stops sync (wrong_server).
   */
  | 'expected_server_id'
  /** The server's data epoch when this device last synced (sync-protocol.md). */
  | 'data_epoch'
  /** The server and device details last registered there, as JSON. */
  | 'registration'
  | 'status'
  | 'last_push_at'
  | 'last_pull_at'
  /** The hub's version when it last answered: a new one gets the changes it refused again (R40). */
  | 'hub_version'
  /** SYNCED_COLUMNS_FINGERPRINT when this device last finished a pull. */
  | 'pulled_columns'
  /**
   * How far a pull of everything has come (a new device, or new columns after an update), so an
   * interrupted one goes on from there instead of starting over. Empty when none is under way.
   */
  | 'refill_cursor'
  /** The hub's `purgedBefore` (Standalone: this device's own) when old deletions last went (ADR-0043). */
  | 'screen_purged_before'
  /** The hub's `purgedThrough` this device last checked its cursor against (ADR-0043). */
  | 'screen_purged_through'
  /** Where the hub last said it is, as JSON `{ at, urls }` (product/tasks-routines-reminders.md §15). */
  | 'learned_urls'
  /**
   * The hub's public key from pairing (ADR-0035): requests are sealed to it, and the hub proves
   * it holds the private half. Not a secret; the device's own private key is in the secret store.
   */
  | 'hub_public_key'
  /**
   * The public half of the hub's recovery key (ADR-0036), as this device last heard it; empty
   * when the hub has none or the device isn't paired. A device whose own key doesn't match asks
   * for the hub's.
   */
  | 'recovery_recipient';

export async function getSyncState(db: ClientDb, key: SyncStateKey): Promise<string | undefined> {
  const row = await db.select().from(syncState).where(eq(syncState.key, key)).get();
  return row?.value;
}

export async function setSyncState(tx: Tx, key: SyncStateKey, value: string): Promise<void> {
  await tx
    .insert(syncState)
    .values({ key, value })
    .onConflictDoUpdate({ target: syncState.key, set: { value } });
}

/**
 * Whether the overdue tasks on today in Days were left open (finding-and-using-data.md §9).
 * One setting for both windows of the PC, kept per device; closed until opened.
 */
export const OVERDUE_OPEN_SETTING = defineSetting('days.overdueOpen', z.boolean(), false);

export async function loadOverdueOpen(db: ClientDb): Promise<boolean> {
  return OVERDUE_OPEN_SETTING.load(db);
}

export async function saveOverdueOpen(tx: Tx, open: boolean, now: string): Promise<void> {
  await OVERDUE_OPEN_SETTING.save(tx, open, now);
}

/**
 * Whether Days shows day coverage (tasks-routines-reminders.md §11). Kept per device, off until
 * turned on.
 */
export const DAY_COVERAGE_SETTING = defineSetting('days.coverage', z.boolean(), false);

export async function loadDayCoverage(db: ClientDb): Promise<boolean> {
  return DAY_COVERAGE_SETTING.load(db);
}

export async function saveDayCoverage(tx: Tx, on: boolean, now: string): Promise<void> {
  await DAY_COVERAGE_SETTING.save(tx, on, now);
}

export type NewAskEntry = typeof askHistory.$inferInsert;

/** Stays on this device by design: Ask history never syncs. */
export async function insertAskEntry(tx: Tx, entry: NewAskEntry): Promise<void> {
  await tx.insert(askHistory).values(entry);
}

export type NewLlmRun = typeof llmRuns.$inferInsert;

/** Local audit row for one model call. Holds no prompts or answers. */
export async function insertLlmRun(tx: Tx, run: NewLlmRun): Promise<void> {
  await tx.insert(llmRuns).values(run);
}
