import { createLogger, toAppError } from '@avchetan/shared';
import type { RecoveryState } from './recovery-store';

const log = createLogger('recovery-key');

/** After a sync, the hub's recovery key is asked about at most this often (one small request). */
export const FOLLOW_RECOVERY_KEY_MS = 10 * 60_000;

/**
 * A PC may make a new recovery key while this device runs (ADR-0037): after each sync, at most
 * once every `everyMs`, `check` settles the key with the hub again (taking this device's copy if
 * there is one) and `onState` hears the answer. Returns the function to call after a sync; it
 * never throws and never runs two checks at once.
 */
export function followRecoveryKey(
  check: () => Promise<RecoveryState>,
  onState: (state: RecoveryState) => void,
  now: () => number,
  everyMs = FOLLOW_RECOVERY_KEY_MS,
): () => Promise<void> {
  let last = now();
  let running = false;
  return async () => {
    if (running || now() - last < everyMs) return;
    running = true;
    last = now();
    try {
      onState(await check());
    } catch (error) {
      // An unreachable hub: the next sync after the interval asks again.
      log.warn('could not follow the hub’s recovery key', { code: toAppError(error).code });
    } finally {
      running = false;
    }
  };
}
