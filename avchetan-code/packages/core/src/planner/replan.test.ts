import { describe, expect, it } from 'vitest';
import { planTime } from './minutes';
import { replanDay } from './replan';

const item = (id: string, startMin: number, lengthMin: number, over = {}) => ({
  id,
  startMin,
  lengthMin,
  fixed: false,
  part: null,
  ...over,
});

describe('replanning from now', () => {
  it('moves what was missed, and keeps what is running, fixed or for the evening', () => {
    const now = 11 * 60 + 30;
    const { placed, unplaced } = replanDay(
      { freeHours: [{ from: 540, to: 1020 }], blocked: [], earliest: now, breakMin: 0 },
      [
        item('missed', 540, 60),
        item('running', 660, 60),
        item('fixed', 840, 30, { fixed: true }),
        item('missed fixed', 600, 30, { fixed: true }),
        item('evening', 1080, 60, { part: 'evening' }),
        item('too long', 720, 300),
      ],
    );
    expect(placed.map(({ key, startMin }) => `${planTime(startMin)} ${key}`)).toEqual([
      '11:00 running',
      '12:00 missed',
      '13:00 missed fixed',
      '14:00 fixed',
      '17:00 evening',
    ]);
    expect(unplaced).toEqual(['too long']);
  });
});
