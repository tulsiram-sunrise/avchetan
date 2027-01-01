import { describe, expect, it } from 'vitest';
import { lengthFor, usualLength } from './lengths';

const gym = [50, 60, 70, 65, 55, 300].map((minutes) => ({ title: 'Gym', minutes }));

describe('how long something takes', () => {
  it('is yours first, then your usual, the AI’s guess and 30 minutes', () => {
    const length = (given: number | null, aiGuess: number | null, samples = gym) =>
      lengthFor({ title: 'gym', given, aiGuess }, samples);
    expect(length(42, 90)).toEqual({ lengthMin: 42, lengthSource: 'given' });
    // The last five only, so the 300 isn't counted.
    expect(length(null, 90)).toEqual({ lengthMin: 60, lengthSource: 'usual' });
    expect(length(null, 92, [])).toEqual({ lengthMin: 90, lengthSource: 'ai' });
    expect(length(null, 5000, [])).toEqual({ lengthMin: 480, lengthSource: 'ai' });
    expect(length(null, null, [])).toEqual({ lengthMin: 30, lengthSource: 'default' });
  });

  it('needs two alike, and prefers the same title over a similar one', () => {
    expect(usualLength('Gym', gym.slice(0, 1))).toBeNull();
    const mixed = [
      { title: 'Gym with Ravi', minutes: 120 },
      { title: 'gym ', minutes: 40 },
      { title: 'Gym', minutes: 50 },
    ];
    expect(usualLength('Gym', mixed)).toBe(45);
    expect(usualLength('Gym', mixed.slice(0, 2))).toBe(80);
  });

  it('doesn’t take a shared word for the same thing', () => {
    const calls = [
      { title: 'Call Mum', minutes: 60 },
      { title: 'Call Asha', minutes: 50 },
    ];
    expect(usualLength('Call the bank', calls)).toBeNull();
  });
});
