import {
  derivedId,
  isValidLocalTime,
  type RepeatRule,
  repeatRuleSchema,
  ValidationError,
} from '@avchetan/shared';
import type { RoutineKind } from '../../schema/enums';
import type { routines } from '../../schema/sqlite/tables';
import type { Row } from '../synced';

/** What a person sets on a routine, and how it is checked before it is saved. */

export type RoutineFields = {
  title: string;
  kind: RoutineKind;
  repeatRule: RepeatRule;
  /** Local `HH:MM`; both or neither. The end may be earlier than the start (past midnight). */
  windowStart?: string | null;
  windowEnd?: string | null;
  categoryId?: string | null;
  tagId?: string | null;
  /** *Tasks can go here* (ADR-0046). Left out, an update keeps what is stored. */
  holdsTasks?: boolean | null | undefined;
};

/** A starter's ID comes from its key, so two devices adding it make one routine. */
export const starterRoutineId = (key: string) => derivedId('routine', 'starter', key);

const WORK_HOURS_ID = starterRoutineId('work-hours');

/**
 * Whether the day planner may put tasks inside this routine's window. Never set means the
 * default: only the *Work hours* starter does (docs/product/day-planner.md#free-hours).
 */
export function routineHoldsTasks(
  routine: Pick<Row<typeof routines>, 'id' | 'holdsTasks'>,
): boolean {
  return routine.holdsTasks ?? routine.id === WORK_HOURS_ID;
}

export function cleanRoutine(fields: RoutineFields) {
  const title = fields.title.trim();
  if (!title) throw new ValidationError('invalid_title', 'Title is empty');
  const rule = repeatRuleSchema.safeParse(fields.repeatRule);
  if (!rule.success) {
    throw new ValidationError('invalid_repeat', 'Invalid repeat rule', {
      details: { issues: rule.error.issues.map((issue) => issue.path.join('.')) },
    });
  }
  const windowStart = fields.windowStart ?? null;
  const windowEnd = fields.windowEnd ?? null;
  const bad = (time: string | null) => time !== null && !isValidLocalTime(time);
  if ((windowStart === null) !== (windowEnd === null) || bad(windowStart) || bad(windowEnd)) {
    throw new ValidationError('invalid_time', 'Invalid time window', {
      details: { windowStart, windowEnd },
    });
  }
  return {
    title,
    kind: fields.kind,
    repeatRule: rule.data,
    windowStart,
    windowEnd,
    categoryId: fields.categoryId ?? null,
    tagId: fields.tagId ?? null,
    ...(fields.holdsTasks === undefined ? {} : { holdsTasks: fields.holdsTasks }),
  };
}
