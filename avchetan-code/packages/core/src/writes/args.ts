import { CONFLICT_COLUMNS, type ConflictTable } from '@avchetan/db/sqlite';
import { isValidLocalDate, repeatRuleSchema } from '@avchetan/shared';
import { z } from 'zod';

/** Argument schemas the writes share (actions.ts). */

export const idArgs = z.object({ id: z.string().min(1) });
export const nameArgs = z.object({ id: z.string().min(1), name: z.string() });
export const mergeArgs = z.object({ id: z.string().min(1), intoId: z.string().min(1) });
export const optionalDate = z.string().nullable().optional();
export const ruleFields = z.object({
  appPattern: z.string(),
  titlePattern: z.string().nullable(),
  projectId: z.string().nullable(),
  tagPaths: z.array(z.string()),
  enabled: z.boolean(),
});
export const conflictArgs = z.object({
  table: z.enum(Object.keys(CONFLICT_COLUMNS) as [ConflictTable, ...ConflictTable[]]),
  id: z.string().min(1),
});
export const localDateSchema = z.string().refine(isValidLocalDate, 'Invalid date');
export const screenAppArgs = z.object({
  app: z.string().trim().min(1).max(260),
  appName: z.string().trim().min(1).max(260),
});
/** One name of an app's time (ADR-0039); left out, the whole app. */
export const contextNameArg = z.string().trim().min(1).max(60).nullish();
/** Every date screen time can hold. */
export const ALL_DAYS = { from: '1970-01-01', to: '9999-12-31' } as const;
export const routineFields = z.object({
  title: z.string(),
  kind: z.enum(['assumed', 'confirm']),
  repeatRule: repeatRuleSchema,
  windowStart: z.string().nullable(),
  windowEnd: z.string().nullable(),
  /** *Tasks can go here* (docs/product/day-planner.md); left out, it stays as it is. */
  holdsTasks: z.boolean().nullable().optional(),
});
