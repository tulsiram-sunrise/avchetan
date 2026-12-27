import { durationText } from '../normalize/day-summary';

/** "45 min", "1 h 20 min"; under a minute is "under 1 min". */
export function screenDurationText(seconds: number): string {
  return seconds < 60 ? 'under 1 min' : durationText(Math.floor(seconds / 60));
}
