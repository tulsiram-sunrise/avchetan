import { join } from 'node:path';
import { nodeDisk } from '../db/encrypted/disk';
import type { OpenHubOptions } from './open-hub';

export const NOW = '2027-01-01T09:00:00.000Z';

/** A test hub's settings, the same in the test and in the process it kills. */
export const testHubOptions = (dir: string): OpenHubOptions => ({
  dataDir: join(dir, 'pglite-data'),
  keySource: { file: join(dir, 'secrets', 'key.txt') },
  now: () => NOW,
  // Killing a process can't show a missing flush, and 1,000 of them are most of a switch's time.
  disk: { ...nodeDisk, sync: () => {} },
  // Seconds each time; the test of the whole switch makes a real one.
  snapshot: async () => {},
});
