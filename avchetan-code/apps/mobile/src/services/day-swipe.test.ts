import { describe, expect, it } from 'vitest';
import { CHANGE_PX, swipeStep } from './day-swipe';

describe('swipeStep', () => {
  it('goes to the next day on a swipe left, the day before on a swipe right', () => {
    expect(swipeStep(-CHANGE_PX - 1, 0)).toBe(1);
    expect(swipeStep(CHANGE_PX + 1, 0)).toBe(-1);
  });

  it('takes a short fast flick', () => {
    expect(swipeStep(-40, -900)).toBe(1);
  });

  it('ignores a short slow move', () => {
    expect(swipeStep(-40, -100)).toBe(0);
    expect(swipeStep(50, 200)).toBe(0);
  });
});
