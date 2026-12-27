import {
  type AppIcons,
  appIconOf,
  appLetter,
  type DayScreenTime,
  deviceSplitText,
  hourBarTop,
  type ScreenGoalProgress,
  screenDurationText,
  topScreenApps,
} from '@avchetan/core';
import { defineSetting } from '@avchetan/db/sqlite';
import type { LocalDate, TimeZone } from '@avchetan/shared';
import { z } from 'zod';
import type { WidgetScreenTime } from '../../modules/widget-look';
import { widgetGoals } from './screen-widget-goals';

/** What the Screen time widget shows with the app lock on (docs/product/phone-screen-time.md §6). */
export const WIDGET_WHILE_LOCKED = ['hide', 'total', 'apps'] as const;
export type WidgetWhileLocked = (typeof WIDGET_WHILE_LOCKED)[number];

/** On this phone only, like the app lock itself. */
export const WIDGET_WHILE_LOCKED_SETTING = defineSetting(
  'screen.widget_while_locked',
  z.enum(WIDGET_WHILE_LOCKED),
  'hide',
);

const TOP_APPS = 5;
const MIN_TOTAL_SEC = 60;
const DATA_URI = 'data:image/png;base64,';

/**
 * What the widget keeps, and nothing it doesn't show: hidden, not even the total leaves the
 * database. `day` lets it start again at midnight without the app.
 */
export function screenWidget(input: {
  day: LocalDate;
  zone: TimeZone;
  show: WidgetWhileLocked;
  data: DayScreenTime;
  icons: AppIcons;
  goals: readonly ScreenGoalProgress[];
}): WidgetScreenTime {
  const { day, zone, show, data, icons } = input;
  if (show === 'hide') return { show, day, zone };
  const total = data.totalSec < MIN_TOTAL_SEC ? null : screenDurationText(data.totalSec);
  if (total === null) return { show, day, zone, total };
  const goals = widgetGoals(input.goals, show);
  if (show === 'total') return { show, day, zone, total, ...goals };
  const top = hourBarTop(data.hours);
  return {
    show,
    day,
    zone,
    total,
    split: deviceSplitText(data.devices),
    hours: data.hours.map((hour) => [hour.pcSec / top, hour.phoneSec / top]),
    apps: topScreenApps(data, TOP_APPS).map(({ app, name, activeSec }) => ({
      name,
      time: screenDurationText(activeSec),
      png: appIconOf(icons, app)?.slice(DATA_URI.length) ?? null,
      ...appLetter(app, name),
    })),
    ...goals,
  };
}
