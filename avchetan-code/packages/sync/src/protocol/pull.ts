import { z } from 'zod';

export const MAX_PULL_LIMIT = 500;

/** Sealed in the body, so the cursor doesn't show in the URL. */
export const pullRequestSchema = z.object({
  cursor: z.int().min(0).default(0),
  limit: z.int().min(1).max(MAX_PULL_LIMIT).default(MAX_PULL_LIMIT),
});
export type PullRequest = z.input<typeof pullRequestSchema>;

export const pullResponseSchema = z.object({
  changes: z.array(
    z.object({ table: z.string(), row: z.record(z.string(), z.unknown()), seq: z.int() }),
  ),
  nextCursor: z.int(),
  hasMore: z.boolean(),
  /** Changes after this page, for a long first download's progress. Older servers leave it out. */
  remaining: z.int().min(0).optional(),
  /**
   * The purge of deleted screen time (ADR-0043). At its last run the hub kept no deletion made
   * before this instant. Left out until the first run, and by hubs before v0.10.2.
   */
  purgedBefore: z.iso.datetime().optional(),
  /** The highest `seq` purged so far: a device whose cursor is below it may have missed one. */
  purgedThrough: z.int().min(0).optional(),
});
export type PullResponse = z.infer<typeof pullResponseSchema>;
