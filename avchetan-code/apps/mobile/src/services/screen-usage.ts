import type { UsageRecorder } from '@avchetan/core';
import { createLogger, toAppError } from '@avchetan/shared';
import { refreshAll } from '../query-client';

const log = createLogger('screen-time');

/**
 * Reads the phone's screen time since the last read, and shows it. It never throws: whatever goes
 * wrong, the background run or opening the app goes on, and the next read covers the same time.
 */
export async function readScreenUsage(usage: UsageRecorder): Promise<void> {
  try {
    const { buckets } = await usage.read();
    if (buckets > 0) refreshAll();
  } catch (error) {
    log.warn('could not read screen usage', { code: toAppError(error).code });
  }
}
