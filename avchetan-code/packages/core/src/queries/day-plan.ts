import type { ClientStore } from '@avchetan/db/sqlite';
import { addDays, type LocalDate } from '@avchetan/shared';
import { routineHours } from '../planner/day-hours';
import type { PlanSource } from '../planner/draft';
import type { ScheduleSource } from '../planner/schedule';
import { PLAN_BREAK_PREFERENCE } from '../planner/settings';

/** The day planner's queries, shared by both apps as in queries/days.ts. */

/** How far back a usual length is looked for. */
const USUAL_DAYS = 365;

/** A day's routine windows and its plan, if it has one. */
async function readDay(store: ClientStore, date: LocalDate) {
  const around = [-1, 0, 1].map((offset) => addDays(date, offset));
  const [plan, routines, ...days] = await Promise.all([
    store.repos.dayPlans.on(store.db, date),
    store.repos.routines.list(store.db),
    ...around.map((day) => store.repos.routines.daysOn(store.db, day)),
  ]);
  const skipped = days.flat().flatMap(({ day }) => (day.status === 'skipped' ? [day] : []));
  return { date, plan, hours: routineHours({ date, routines, skipped }) };
}

export function dayPlanQuery(store: ClientStore, date: LocalDate) {
  return {
    queryKey: ['days', 'plan', date] as const,
    queryFn: () => readDay(store, date),
  };
}

/** All a new plan for these days starts from. Nothing of it leaves the device. */
export function planSourceQuery(store: ClientStore, dates: readonly LocalDate[]) {
  return {
    queryKey: ['days', 'plan-source', dates] as const,
    queryFn: async (): Promise<PlanSource> => {
      const last = dates.at(-1) ?? '';
      const [days, openTasks, dueTasks, samples, breakMin] = await Promise.all([
        Promise.all(dates.map((date) => readDay(store, date))),
        store.queries.openTasks(store.db),
        store.queries.tasksDueBy(store.db, last),
        store.queries.lengthSamples(store.db, addDays(last, -USUAL_DAYS)),
        PLAN_BREAK_PREFERENCE.load(store.db),
      ]);
      return { days, openTasks, dueTasks, samples, breakMin };
    },
  };
}

/** All a regular schedule starts from. Nothing of it leaves the device. */
export function scheduleSourceQuery(store: ClientStore, today: LocalDate) {
  return {
    queryKey: ['routines', 'schedule-source', today] as const,
    queryFn: async (): Promise<ScheduleSource> => {
      const [routines, samples, breakMin] = await Promise.all([
        store.repos.routines.list(store.db),
        store.queries.lengthSamples(store.db, addDays(today, -USUAL_DAYS)),
        PLAN_BREAK_PREFERENCE.load(store.db),
      ]);
      return { today, routines, samples, breakMin };
    },
  };
}
