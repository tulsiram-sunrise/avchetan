import { type Cancel, createLogger, type Scheduler, toAppError } from '@avchetan/shared';

/**
 * Daily copies of the device's database (docs/product/advancements.md §8). Each app supplies
 * how to copy the file; this decides when. One file per local day, the newest 7 kept.
 */

export const BACKUPS_KEPT = 7;
const CHECK_EVERY_MS = 60 * 60_000;

const log = createLogger('backup');

/**
 * Which device made a backup, in its name: its kind and the last 4 hex digits of its ID
 * (`pc-3f9a`), so two devices saving to one shared folder never take or prune each other's
 * files (Day 16 security review).
 */
export function backupTag(kind: 'pc' | 'phone', deviceId: string): string {
  return `${kind}-${deviceId.replace(/-/g, '').slice(-4).toLowerCase()}`;
}

/**
 * `avchetan-<tag>-YYYY-MM-DD.db.age`, encrypted to the recovery key (security spec §10); the apps
 * accept only names of this shape (and list the date-only names from before Day 16).
 */
export function backupFileName(localDate: string, tag: string): string {
  return `avchetan-${tag}-${localDate}.db.age`;
}

const BACKUP_NAME = /^avchetan-(?:([a-z]+-[0-9a-f]{4})-)?(\d{4}-\d{2}-\d{2})\.db(\.age)?$/;

/**
 * The backups to delete once `name` is made, keeping the newest `keep`: only this device's own
 * (the tag in `name`) and untagged ones from before Day 16, and only those dated up to `name`'s
 * day, so a file from a clock that ran ahead is never taken for the newest. With `encryptedOnly`
 * (a folder the person picked), plain `.db` files are never touched.
 */
export function backupsToPrune(
  names: readonly string[],
  name: string,
  keep: number,
  encryptedOnly = false,
): string[] {
  const made = BACKUP_NAME.exec(name);
  if (!made?.[1] || !made[2]) return [];
  const [, tag, today] = made;
  const candidates = names.flatMap((candidate) => {
    const match = BACKUP_NAME.exec(candidate);
    if (!match?.[2] || match[2] > today) return [];
    if (match[1] !== undefined && match[1] !== tag) return [];
    if (encryptedOnly && !match[3]) return [];
    return [{ name: candidate, date: match[2], own: match[1] === tag }];
  });
  candidates.sort((a, b) =>
    a.date === b.date ? Number(b.own) - Number(a.own) : b.date.localeCompare(a.date),
  );
  return candidates.slice(keep).map((candidate) => candidate.name);
}

export type DailyBackupOptions = {
  scheduler: Scheduler;
  /** Today's local date, `YYYY-MM-DD`. */
  today: () => string;
  /** The file for a day: `backupFileName` with the device's tag, or the hub's own names. */
  fileName: (localDate: string) => string;
  /** Copies the database to `name` unless that file exists, then prunes to `keep`. */
  backup: (name: string, keep: number) => Promise<unknown>;
};

/** Backs up now if today has no backup yet, then checks every hour (a new day starts one). */
export function startDailyBackups(options: DailyBackupOptions): Cancel {
  let done: string | null = null;
  let running = false;

  async function tick(): Promise<void> {
    const name = options.fileName(options.today());
    if (name === done || running) return;
    running = true;
    const started = Date.now();
    try {
      await options.backup(name, BACKUPS_KEPT);
      done = name;
      log.info('backup ready', { durationMs: Date.now() - started });
    } catch (error) {
      log.warn('backup failed', { code: toAppError(error).code });
    } finally {
      running = false;
    }
  }

  void tick();
  return options.scheduler.every(CHECK_EVERY_MS, () => void tick());
}
