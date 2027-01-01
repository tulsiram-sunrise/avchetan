import { z } from 'zod';

/** Limits and shapes of a day plan (ADR-0046), shared by the repository and the sync checks. */

/** A plan may run until 12:00 the next day, counted in minutes from its own midnight. */
export const MAX_PLAN_MIN = 36 * 60;
/** The longest one item can be: a whole day. */
export const MAX_PLAN_ITEM_MIN = 24 * 60;
export const MAX_FREE_HOURS = 24;

/** A stretch of the day that may be planned, in minutes from the plan day's midnight. */
export const planHoursSchema = z
  .object({
    from: z.int().min(0).max(MAX_PLAN_MIN),
    to: z.int().min(0).max(MAX_PLAN_MIN),
  })
  .refine(({ from, to }) => from < to, 'Ends before it starts');
export type PlanHours = z.infer<typeof planHoursSchema>;

export const freeHoursSchema = z.array(planHoursSchema).max(MAX_FREE_HOURS);

/** What sync carries: any short list, so one from a newer device passes on (ADR-0032). */
export const freeHoursWireSchema = z
  .array(z.json())
  .refine((hours) => JSON.stringify(hours).length <= 4096, 'Too many free hours');

/** A stored plan's free hours, or none when this version can't read them. */
export function readFreeHours(value: unknown): PlanHours[] {
  const parsed = freeHoursSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}
