import { derivedId, isUtcInstant, isValidLocalDate, ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import { LATE_FROM_HOUR, NIGHT_ENDS_HOUR } from '../../schema/late-hours';
import type {
  focusBlocks,
  screenBuckets,
  screenDays,
  screenIgnoredApps,
} from '../../schema/sqlite/tables';
import type { Row } from '../synced';

/** Screen time's rows, what a write may hold, and the IDs that make writes converge (screen-time.ts). */

export type ScreenBucket = Row<typeof screenBuckets>;
export type ScreenDay = Row<typeof screenDays>;
/**
 * One app's time as readers get it: an hour's, or a folded day's, whose `hour` is null and which
 * says how much of it was late (ADR-0043).
 */
export type ScreenTimeRow = ScreenBucket | (ScreenDay & { hour: null });
export type FocusBlock = Row<typeof focusBlocks>;
export type ScreenIgnoredApp = Row<typeof screenIgnoredApps>;

export const localDateSchema = z.string().refine(isValidLocalDate, 'Expected YYYY-MM-DD');
export const instantSchema = z.string().refine(isUtcInstant, 'Expected a UTC instant');
const seconds = z.int().nonnegative();
export const appSchema = z.string().trim().min(1).max(260);

/** Time to add to one hour of one app and project, from one write. */
export const screenTimeAddSchema = z.object({
  loggedDate: localDateSchema,
  hour: z.int().min(0).max(23),
  app: appSchema,
  appName: z.string().trim().min(1).max(260),
  projectId: z.uuid().nullable(),
  /** The folder, solution or design file an editor's title named (ADR-0039). */
  contextName: z.string().trim().min(1).max(60).nullish(),
  tagPaths: z.array(z.string()),
  activeSec: seconds,
  switchCount: seconds,
  /** The longest unbroken visit in this hour that this write saw. */
  maxStreakSec: seconds,
});
export type ScreenTimeAdd = z.infer<typeof screenTimeAddSchema>;

/** A focus block as found so far; it may grow at the next write. */
export const focusBlockFieldsSchema = z
  .object({
    loggedDate: localDateSchema,
    startedAt: instantSchema,
    endedAt: instantSchema,
    activeSec: seconds,
    projectId: z.uuid().nullable(),
    app: appSchema.nullable(),
  })
  .refine((block) => block.startedAt <= block.endedAt, 'A focus block ends after it starts');
export type FocusBlockFields = z.infer<typeof focusBlockFieldsSchema>;

/** Unassigned time in one app (or one of its names): dates `from`–`to`, hours before `before`. */
export const unassignedRangeSchema = z.object({
  app: appSchema,
  /** Only the hours with this context name (ADR-0039); left out, every hour of the app. */
  contextName: z.string().trim().min(1).max(60).nullish(),
  from: localDateSchema,
  to: localDateSchema,
  before: z.object({ loggedDate: localDateSchema, hour: z.int().min(0).max(24) }),
});
export type UnassignedRange = z.infer<typeof unassignedRangeSchema>;

export function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError('invalid_screen_time', 'Screen time that can’t be stored', {
      details: { issues: parsed.error.issues.length },
    });
  }
  return parsed.data;
}

/** Windows file names ignore case, so `code.exe` and `Code.exe` are one app. */
export const appKey = (app: string) => app.trim().toLowerCase();

/** The context name joins the ID only when there is one, so v0.8.0's rows keep theirs (ADR-0039). */
export const screenBucketId = (
  deviceId: string,
  loggedDate: string,
  hour: number,
  app: string,
  projectId: string | null,
  contextName: string | null = null,
) => {
  const name = contextName?.trim().toLowerCase();
  return name
    ? derivedId('screen_bucket', deviceId, loggedDate, hour, appKey(app), projectId ?? 'none', name)
    : derivedId('screen_bucket', deviceId, loggedDate, hour, appKey(app), projectId ?? 'none');
};

export const screenDayId = (
  deviceId: string,
  loggedDate: string,
  app: string,
  projectId: string | null,
  contextName: string | null,
) => {
  const name = contextName?.trim().toLowerCase();
  return derivedId(
    'screen_day',
    deviceId,
    loggedDate,
    appKey(app),
    projectId ?? 'none',
    ...(name ? [name] : []),
  );
};

/** Whether a row is an hour's, not a folded day's. */
export const isHourRow = (row: ScreenTimeRow): row is ScreenBucket => row.hour !== null;

/** How much of a row's time was from 23:00, and before 04:00. */
export function latePartsOf(row: ScreenTimeRow): { eveningSec: number; morningSec: number } {
  if (row.hour === null) return { eveningSec: row.eveningSec, morningSec: row.morningSec };
  return {
    eveningSec: row.hour >= LATE_FROM_HOUR ? row.activeSec : 0,
    morningSec: row.hour < NIGHT_ENDS_HOUR ? row.activeSec : 0,
  };
}

export const focusBlockId = (deviceId: string, startedAt: string) =>
  derivedId('focus_block', deviceId, startedAt);

export const screenIgnoredAppId = (app: string) => derivedId('screen_ignored_app', appKey(app));
