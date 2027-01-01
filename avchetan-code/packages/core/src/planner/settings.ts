import { definePreference } from '@avchetan/db/sqlite';
import { z } from 'zod';
import { durationText } from '../normalize/day-summary';
import { DEFAULT_BREAK_MIN } from './place';

/** What the break setting offers; 0 is no breaks. */
export const PLAN_BREAK_CHOICES = [0, 5, 10, 15, 20, 30] as const;

export const planBreakSchema = z.int().min(0).max(60);

/** Synced, since a plan is the same on every device (docs/product/day-planner.md#placing). */
export const PLAN_BREAK_PREFERENCE = definePreference(
  'planner.break_min',
  planBreakSchema,
  DEFAULT_BREAK_MIN,
);

export const planBreakLabel = (minutes: number): string =>
  minutes === 0 ? 'No breaks' : durationText(minutes);

/** The offered lengths, and the stored one when another version offers more. */
export function planBreakChoices(current: number): number[] {
  return [...new Set<number>([...PLAN_BREAK_CHOICES, current])].sort((a, b) => a - b);
}
