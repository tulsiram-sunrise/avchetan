/** Deleted screen time is kept at least this long (ADR-0043), well past the 7 daily backups. */
export const PURGE_AFTER_DAYS = 30;

const DAY_MS = 86_400_000;

/** Screen time deleted before this instant is old enough to be removed for good. */
export const purgeCutoff = (now: string): string =>
  new Date(Date.parse(now) - PURGE_AFTER_DAYS * DAY_MS).toISOString();
