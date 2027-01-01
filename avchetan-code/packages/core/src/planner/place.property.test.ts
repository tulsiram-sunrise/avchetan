import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { type PlaceItem, placeDay } from './place';

/** "Placed items never overlap each other or a blocking routine" (day-planner.md, Done when). */

const window = fc
  .tuple(fc.integer({ min: 0, max: 1900 }), fc.integer({ min: 5, max: 600 }))
  .map(([from, length]) => ({ from, to: Math.min(2160, from + length) }));
const items = fc
  .array(
    fc.record({
      lengthMin: fc.integer({ min: 1, max: 300 }),
      fixedStart: fc.option(fc.integer({ min: 0, max: 1800 }), { nil: null, freq: 5 }),
      part: fc.constantFrom(
        null,
        null,
        'morning' as const,
        'afternoon' as const,
        'evening' as const,
      ),
      due: fc.boolean(),
      offered: fc.boolean(),
    }),
    { maxLength: 12 },
  )
  .map((list) => list.map((item, index): PlaceItem => ({ ...item, key: `i${index}` })));
const day = fc.record({
  freeHours: fc.array(window, { maxLength: 4 }),
  blocked: fc.array(window, { maxLength: 4 }),
  earliest: fc.integer({ min: 0, max: 1440 }),
  breakMin: fc.constantFrom(0, 10, 15),
});

describe('any day', () => {
  it('overlaps nothing it placed, and accounts for every item', () => {
    fc.assert(
      fc.property(day, items, (on, list) => {
        const result = placeDay(on, list);
        expect([...result.placed.map(({ key }) => key), ...result.unplaced].sort()).toEqual(
          list.map(({ key }) => key).sort(),
        );
        const byKey = new Map(list.map((item) => [item.key, item]));
        const taken = result.placed.flatMap(({ key, startMin }) => {
          const item = byKey.get(key);
          return item ? [{ item, from: startMin, to: startMin + item.lengthMin }] : [];
        });
        for (const one of taken) {
          if (one.item.fixedStart !== null) {
            expect(one.from).toBe(one.item.fixedStart);
            continue;
          }
          expect(one.from).toBeGreaterThanOrEqual(on.earliest);
          const others = [...taken.filter((each) => each !== one), ...on.blocked];
          expect(others.filter((each) => each.from < one.to && one.from < each.to)).toEqual([]);
        }
      }),
      { numRuns: 500 },
    );
  });

  it('places everything typed that fits without the ticked tasks', () => {
    fc.assert(
      fc.property(day, items, (on, list) => {
        const typed = list.filter(({ offered }) => !offered);
        const alone = placeDay(on, typed).placed.map(({ key }) => key);
        const all = placeDay(on, list).placed.map(({ key }) => key);
        expect(all).toEqual(expect.arrayContaining(alone));
      }),
      { numRuns: 300 },
    );
  });
});
