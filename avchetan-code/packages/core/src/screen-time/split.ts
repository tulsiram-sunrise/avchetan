import { screenDurationText } from './duration';
import { isPhoneApp } from './phone-apps';

/** Time on the PCs and on the phone, kept apart (docs/product/phone-screen-time.md §2). */
export type DeviceSplit = { pcSec: number; phoneSec: number };

/** One local hour of a day, for the card's bars. */
export type ScreenHour = DeviceSplit & { hour: number };

const HOURS = 24;
const HOUR_SEC = 60 * 60;
/** Less than this isn't worth naming a device for. */
const MIN_PART_SEC = 60;

type Counted = { app: string; activeSec: number };

export function addToSplit(split: DeviceSplit, bucket: Counted): void {
  if (isPhoneApp(bucket.app)) split.phoneSec += bucket.activeSec;
  else split.pcSec += bucket.activeSec;
}

/** All 24 hours, the empty ones too, so every day's bars stand in the same places. */
export function screenHours(buckets: readonly (Counted & { hour: number })[]): ScreenHour[] {
  const hours = Array.from({ length: HOURS }, (_, hour) => ({ hour, pcSec: 0, phoneSec: 0 }));
  for (const bucket of buckets) {
    const hour = hours[bucket.hour];
    if (hour) addToSplit(hour, bucket);
  }
  return hours;
}

/** The height the bars are drawn against: an hour, or more when devices were used at once. */
export const hourBarTop = (hours: readonly ScreenHour[]) =>
  Math.max(HOUR_SEC, ...hours.map((hour) => hour.pcSec + hour.phoneSec));

const partsText = ({ pcSec, phoneSec }: DeviceSplit) =>
  [
    pcSec > 0 ? `PC ${screenDurationText(pcSec)}` : '',
    phoneSec > 0 ? `Phone ${screenDurationText(phoneSec)}` : '',
  ].filter(Boolean);

const clock = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** *14:00–15:00: PC 40 min · Phone 12 min*. */
export function screenHourText(hour: ScreenHour): string {
  const parts = partsText(hour);
  const range = `${clock(hour.hour)}–${clock((hour.hour + 1) % HOURS)}`;
  return `${range}: ${parts.length > 0 ? parts.join(' · ') : 'nothing'}`;
}

/** The bars in words, for a screen reader: every hour with screen time. */
export const screenHoursText = (hours: readonly ScreenHour[]) =>
  `Screen time by hour. ${hours
    .filter((hour) => hour.pcSec + hour.phoneSec > 0)
    .map(screenHourText)
    .join('. ')}`;

/** *PC 4 h 40 min · Phone 1 h 30 min*, on a day with both; null with only one of them. */
export function deviceSplitText(split: DeviceSplit): string | null {
  const both = split.pcSec >= MIN_PART_SEC && split.phoneSec >= MIN_PART_SEC;
  return both ? partsText(split).join(' · ') : null;
}

/** The total for the brief, the weekly review and Ask, naming the phone when it counted. */
export function onScreenText(totalSec: number, split: DeviceSplit): string {
  const total = screenDurationText(totalSec);
  if (deviceSplitText(split)) {
    const [pc, phone] = [split.pcSec, split.phoneSec].map(screenDurationText);
    return `${total} on screens: PC ${pc}, phone ${phone}`;
  }
  return split.phoneSec > split.pcSec ? `${total} on the phone` : `${total} on screen`;
}
