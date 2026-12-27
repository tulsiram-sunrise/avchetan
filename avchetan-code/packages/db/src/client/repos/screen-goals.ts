import { derivedId } from '@avchetan/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { SCREEN_GOAL_DEVICES, SCREEN_GOAL_DIRECTIONS } from '../../schema/enums';
import { screenGoals } from '../../schema/sqlite/tables';
import type { ClientDb, Tx } from '../database';
import { getById, live, type RepoDeps, type Row, softDeleteSynced, upsertSynced } from '../synced';
import { appKey, appSchema, parse } from './screen-time-schema';

/**
 * Screen time goals and soft limits (ADR-0042, docs/product/screen-time-goals.md §1): *YouTube at
 * most 30 min a day*. A goal counts every day; its progress is worked out in core, never stored.
 */

export type ScreenGoal = Row<typeof screenGoals>;

const MINUTES_IN_A_DAY = 1440;

const common = {
  direction: z.enum(SCREEN_GOAL_DIRECTIONS),
  minutes: z.int().min(1).max(MINUTES_IN_A_DAY),
  /** Left out, a switch keeps what the goal has; a new goal gets on, on and off. */
  onCard: z.boolean().optional(),
  onWidget: z.boolean().optional(),
  notify: z.boolean().optional(),
};

export const screenGoalFieldsSchema = z.discriminatedUnion('subject', [
  z.object({ subject: z.literal('app'), app: appSchema, appName: appSchema, ...common }),
  z.object({ subject: z.literal('project'), projectId: z.uuid(), ...common }),
  z.object({ subject: z.literal('total'), devices: z.enum(SCREEN_GOAL_DEVICES), ...common }),
]);
export type ScreenGoalFields = z.infer<typeof screenGoalFieldsSchema>;

type Subject = { app: string | null; appName: string | null; projectId: string | null };
const NOTHING: Subject = { app: null, appName: null, projectId: null };

/** The same goal made on two devices is one row, so the last change wins. */
export function screenGoalId(goal: ScreenGoalFields): string {
  const about =
    goal.subject === 'app'
      ? appKey(goal.app)
      : goal.subject === 'project'
        ? goal.projectId
        : goal.devices;
  return derivedId('screen_goal', goal.subject, about, goal.direction);
}

export function screenGoalsRepo(deps: RepoDeps) {
  return {
    /** Makes a goal, or changes the one with the same subject and direction. */
    async save(tx: Tx, raw: ScreenGoalFields): Promise<ScreenGoal> {
      const goal = parse(screenGoalFieldsSchema, raw);
      const id = screenGoalId(goal);
      const stored = await getById(tx, screenGoals, id);
      const existing = stored?.deletedAt ? undefined : stored;
      const about: Subject =
        goal.subject === 'app'
          ? { ...NOTHING, app: goal.app, appName: goal.appName }
          : goal.subject === 'project'
            ? { ...NOTHING, projectId: goal.projectId }
            : NOTHING;
      return upsertSynced(tx, deps, screenGoals, {
        id,
        subject: goal.subject,
        ...about,
        devices: goal.subject === 'total' ? goal.devices : 'all',
        direction: goal.direction,
        minutes: goal.minutes,
        onCard: goal.onCard ?? existing?.onCard ?? true,
        onWidget: goal.onWidget ?? existing?.onWidget ?? true,
        notify: goal.notify ?? existing?.notify ?? false,
      });
    },

    /** Every goal, oldest first, also those a newer device made that this version can't show. */
    list(db: ClientDb | Tx): Promise<ScreenGoal[]> {
      return db
        .select()
        .from(screenGoals)
        .where(live(screenGoals))
        .orderBy(asc(screenGoals.createdAt), asc(screenGoals.id));
    },

    /** Deletes a goal; returns whether there was one. */
    async remove(tx: Tx, id: string): Promise<boolean> {
      return (await softDeleteSynced(tx, deps, screenGoals, [id])).length > 0;
    },

    /** Deletes an app's goals, with **Ignore app**. Returns how many. */
    async removeApp(tx: Tx, app: string): Promise<number> {
      const key = appKey(parse(appSchema, app));
      const rows = await tx
        .select({ id: screenGoals.id })
        .from(screenGoals)
        .where(
          and(
            live(screenGoals),
            eq(screenGoals.subject, 'app'),
            sql`lower(${screenGoals.app}) = ${key}`,
          ),
        );
      const deleted = await softDeleteSynced(
        tx,
        deps,
        screenGoals,
        rows.map((row) => row.id),
      );
      return deleted.length;
    },
  };
}
