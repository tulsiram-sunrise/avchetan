import { createLogger, toAppError } from '@avchetan/shared';
import type { AppServices } from '../app-services';
import { refreshAll } from '../query-client';
import { showGoalNotices } from './goal-notices';

const log = createLogger('screen-time');

/**
 * Reads the phone's screen time since the last read, and shows it, with a notification for a goal it
 * passed or reached. It never throws: whatever goes
 * wrong, the background run or opening the app goes on, and the next read covers the same time.
 */
export async function readScreenUsage({
  store,
  usage,
}: Pick<AppServices, 'store' | 'usage'>): Promise<void> {
  try {
    const { buckets, added } = await usage.read();
    if (buckets > 0) refreshAll();
    await showGoalNotices(store, added);
  } catch (error) {
    log.warn('could not read screen usage', { code: toAppError(error).code });
  }
}
