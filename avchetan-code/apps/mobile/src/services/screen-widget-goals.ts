import { goalProgressText, type ScreenGoalProgress } from '@avchetan/core';
import type { WidgetGoal } from '../../modules/widget-look';
import type { WidgetWhileLocked } from './screen-widget';

/** As many as the wide form lists. */
const MAX_GOALS = 2;

const isTotal = ({ goal }: ScreenGoalProgress) => goal.subject === 'total';

const mark = ({ state }: ScreenGoalProgress) =>
  state === 'passed' ? '! ' : state === 'reached' ? '✓ ' : '';

/** *24 of 30 min*: a line on the widget has no room for how much it is over. */
const amount = (progress: ScreenGoalProgress) => goalProgressText(progress).split(',')[0] ?? '';

const said = (progress: ScreenGoalProgress) =>
  `Goal, ${progress.name}: ${goalProgressText(progress)}`;

const SHORT_DEVICES = { all: '', pc: 'PC ', phone: 'Phone ' } as const;

/**
 * The goals the Screen time widget may show (docs/product/screen-time-goals.md §1): the first two
 * for the wide form, and one about the total for the small ones, the one for all screens first.
 * With only the total showing while the app lock is on, goals about an app or a project stay out.
 */
export function widgetGoals(
  progress: readonly ScreenGoalProgress[],
  show: Exclude<WidgetWhileLocked, 'hide'>,
): { goals: WidgetGoal[]; totalGoal: WidgetGoal | null } {
  const shown = progress.filter((each) => each.goal.onWidget && (show === 'apps' || isTotal(each)));
  const totals = shown.filter(isTotal);
  const total = totals.find((each) => each.devices === 'all') ?? totals[0];
  return {
    goals: shown.slice(0, MAX_GOALS).map((each) => ({
      name: `${mark(each)}${each.name}`,
      time: amount(each),
      said: said(each),
    })),
    totalGoal: total
      ? {
          name: total.name,
          time: `${mark(total)}${SHORT_DEVICES[total.devices]}${amount(total)}`,
          said: said(total),
        }
      : null,
  };
}
