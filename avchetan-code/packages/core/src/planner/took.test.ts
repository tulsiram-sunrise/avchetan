import type { PlannedItem } from '@avchetan/db/sqlite';
import { describe, expect, it } from 'vitest';
import { tookMinutes } from './took';

const DAY = '2026-10-27';
const took = (doneAt: string | null, actualMin: number | null = null) =>
  tookMinutes(
    { item: { startMin: 600, lengthMin: 60, doneAt, actualMin }, task: null } as PlannedItem,
    DAY,
    'UTC',
  );

describe('how long an item took', () => {
  it('runs from its start to the tick, when that is believable', () => {
    expect(took(`${DAY}T11:32:00.000Z`)).toBe(90);
    expect(took(`${DAY}T10:30:00.000Z`)).toBe(30);
  });

  it('is the planned length after an early or a late tick', () => {
    expect(took(`${DAY}T10:20:00.000Z`)).toBe(60);
    expect(took(`${DAY}T20:00:00.000Z`)).toBe(60);
    expect(took('2026-10-28T10:40:00.000Z')).toBe(60);
  });

  it('is what was corrected, and nothing before it is done', () => {
    expect(took(`${DAY}T11:30:00.000Z`, 45)).toBe(45);
    expect(took(null, 45)).toBeNull();
  });
});
