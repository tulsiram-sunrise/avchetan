import { routineHoldsTasks } from '@avchetan/db/sqlite';
import { describeRepeatRule, repeatRuleSchema } from '@avchetan/shared';

/**
 * "Every day · 22:30–06:00" for a routine's list line, with *tasks can go here* when the day planner
 * may use its time. Says so when the rule can't be read.
 */
export function describeRoutine(routine: {
  id: string;
  holdsTasks: boolean | null;
  repeatRule: unknown;
  windowStart: string | null;
  windowEnd: string | null;
}): string {
  const rule = repeatRuleSchema.safeParse(routine.repeatRule);
  const when = rule.success
    ? describeRepeatRule(rule.data)
    : 'Repeat set by a newer version of Avchetan';
  if (!routine.windowStart || !routine.windowEnd) return when;
  const holds = routineHoldsTasks(routine) ? ' · tasks can go here' : '';
  return `${when} · ${routine.windowStart}–${routine.windowEnd}${holds}`;
}
