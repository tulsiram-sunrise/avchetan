import { describe, expect, it } from 'vitest';
import { CHANGE_PX, slideTargets, swipeStep } from './day-swipe';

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

describe('slideTargets', () => {
  it('sends the day away the way the finger went and brings the next one from the other side', () => {
    expect(slideTargets(1, 400)).toEqual({ out: -400, from: 400 });
    expect(slideTargets(-1, 400)).toEqual({ out: 400, from: -400 });
  });
});
