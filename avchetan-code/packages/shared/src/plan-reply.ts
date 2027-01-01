import { z } from 'zod';
import { isValidLocalDate, isValidLocalTime, type Weekday } from './dates';

/**
 * What a model answers when it reads what you have to do and when you are free (ADR-0046,
 * docs/product/day-planner.md#5-what-the-ai-sees), also sent by a hub. Flat, with every field
 * required, for strict JSON-schema providers and small models. Core turns it into a draft to
 * check; nothing of it is saved as it is.
 */

/** The longest text that can be typed for a plan. */
export const MAX_PLAN_CHARS = 500;
export const MAX_PLAN_ITEMS = 30;
const DAY_MINUTES = 24 * 60;

const WEEKDAYS = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
] as const satisfies readonly Weekday[];

const DAY_WORDS: ReadonlySet<string> = new Set(['today', 'tomorrow', ...WEEKDAYS]);

const isDay = (day: string) => DAY_WORDS.has(day) || isValidLocalDate(day);
const isTimeOrNone = (time: string) => time === '' || isValidLocalTime(time);

const daySchema = z.string().refine(isDay, 'today, tomorrow, a weekday or YYYY-MM-DD');
const timeSchema = z.string().refine(isValidLocalTime, 'A time as HH:MM');

const itemSchema = z.object({
  title: z.string().trim().min(1).describe('What to do, in the words typed, without its time'),
  minutes: z
    .number()
    .min(0)
    .max(DAY_MINUTES)
    .describe('How long it takes, only if they said so; otherwise 0'),
  guess: z
    .number()
    .min(0)
    .max(DAY_MINUTES)
    .describe('Your own guess of how many minutes it usually takes'),
  at: z
    .string()
    .refine(isTimeOrNone, 'A time as HH:MM, or ""')
    .describe('Its start as HH:MM, only if they said so; otherwise ""'),
  until: z
    .string()
    .refine(isTimeOrNone, 'A time as HH:MM, or ""')
    .describe('Its end as HH:MM, only if they said so; otherwise ""'),
  part: z
    .enum(['none', 'morning', 'afternoon', 'evening'])
    .describe('Only if they said so; otherwise "none"'),
  day: z
    .string()
    .refine((day) => day === '' || isDay(day), 'One of the days, or ""')
    .describe('Which of the days, only if they said so; otherwise ""'),
  weekdays: z
    .array(z.enum(WEEKDAYS))
    .describe('In a schedule: the days it repeats on, only if they said so; otherwise empty'),
  kind: z.enum(['work', 'break']).describe('break for meals, rest and free time; otherwise work'),
  hours: z
    .enum(['none', 'work', 'sleep'])
    .describe('work for their job or school hours, sleep for the night; otherwise none'),
});
export type PlanReplyItem = z.infer<typeof itemSchema>;

export const planReplySchema = z.object({
  kind: z
    .enum(['day_plan', 'schedule', 'none'])
    .describe('schedule for a routine that repeats; none when there is nothing to plan'),
  days: z
    .array(daySchema)
    .describe('Only the days they named: today, tomorrow, a weekday or YYYY-MM-DD'),
  free: z
    .array(z.object({ from: timeSchema, to: timeSchema }))
    .describe('When they said they are free, as HH:MM; otherwise empty'),
  items: z
    .array(itemSchema)
    .refine((items) => items.length <= MAX_PLAN_ITEMS, `At most ${MAX_PLAN_ITEMS} items`),
});
export type PlanReply = z.infer<typeof planReplySchema>;
