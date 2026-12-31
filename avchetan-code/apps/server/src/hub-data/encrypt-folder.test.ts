import { describe, expect, it } from 'vitest';
import { SWITCH_STEPS, type SwitchStep } from './encrypt-folder';
import { openHub } from './open-hub';
import { countNotes, ROWS, readableHubs } from './test-hub';

const { newHub } = readableHubs();

describe('a switch that fails', () => {
  it.each(SWITCH_STEPS)(
    'runs on whichever data is whole when something fails at "%s"',
    async (stop) => {
      const { options, openAndCheck } = newHub();
      const reached = (step: SwitchStep) => {
        if (step === stop) throw new Error('disk trouble');
      };
      const { database, readable } = await openHub({ ...options, reached });
      expect(readable).toBe(stop === 'switched' ? null : 'failed');
      expect(await countNotes(database)).toBe(ROWS);
      await database.close();
      await openAndCheck(true);
    },
    120_000,
  );
});
