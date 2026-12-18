import { describe, expect, it } from 'vitest';
import { followRecoveryKey } from './follow-recovery-key';
import type { RecoveryState } from './recovery-store';

describe('followRecoveryKey (ADR-0037)', () => {
  it('asks the hub again after a sync only once the interval has passed', async () => {
    let clock = 0;
    let checks = 0;
    const states: RecoveryState[] = [];
    const afterSync = followRecoveryKey(
      async () => {
        checks++;
        return 'ready';
      },
      (state) => states.push(state),
      () => clock,
      1_000,
    );

    await afterSync();
    expect(checks).toBe(0);
    clock = 1_000;
    await afterSync();
    await afterSync();
    expect(checks).toBe(1);
    expect(states).toEqual(['ready']);
    clock = 2_500;
    await afterSync();
    expect(checks).toBe(2);
  });

  it('never runs two checks at once, and a failed one is tried after the next interval', async () => {
    let clock = 5_000;
    let checks = 0;
    let release: () => void = () => undefined;
    const afterSync = followRecoveryKey(
      () => {
        checks++;
        return new Promise<RecoveryState>((_, reject) => {
          release = () => reject(new TypeError('fetch failed'));
        });
      },
      () => undefined,
      () => clock,
      1_000,
    );
    clock = 6_000;
    const first = afterSync();
    clock = 9_000;
    await afterSync();
    expect(checks).toBe(1);

    // The interval counts from when the failed check started.
    release();
    await expect(first).resolves.toBeUndefined();
    void afterSync();
    expect(checks).toBe(2);
  });
});
