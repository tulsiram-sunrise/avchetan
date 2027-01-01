import { describe, expect, it } from 'vitest';
import { planTime } from './minutes';
import { type PlaceDay, type PlaceItem, placeDay, placeDays } from './place';

const at = (time: string) => {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
};
const hours = (from: string, to: string) => ({ from: at(from), to: at(to) });
const day = (over: Partial<PlaceDay> = {}): PlaceDay => ({
  freeHours: [hours('10:00', '18:00')],
  blocked: [],
  earliest: 0,
  breakMin: 10,
  ...over,
});
const item = (key: string, lengthMin: number, over: Partial<PlaceItem> = {}): PlaceItem => ({
  key,
  lengthMin,
  fixedStart: null,
  part: null,
  due: false,
  offered: false,
  ...over,
});
const place = (on: PlaceDay, ...items: PlaceItem[]) => {
  const { placed, unplaced, overlapping } = placeDay(on, items);
  return {
    plan: placed.map(({ key, startMin }) => `${planTime(startMin)} ${key}`),
    unplaced,
    overlapping,
  };
};

describe('placing items in a day', () => {
  it('goes around routines and fixed times, with a break after an hour or more', () => {
    const lunch = day({ blocked: [hours('13:00', '14:00')] });
    expect(
      place(
        lunch,
        item('report', 120),
        item('bank', 15),
        item('gym', 60, { fixedStart: at('17:00') }),
        item('garage', 120),
      ),
    ).toEqual({
      // The break before the gym is kept too: 14:00 to 16:00 leaves one.
      plan: ['10:00 report', '12:10 bank', '14:00 garage', '17:00 gym'],
      unplaced: [],
      overlapping: [],
    });
  });

  it('puts due tasks before the rest, which keep the order typed', () => {
    expect(place(day(), item('b', 30), item('a', 30), item('due', 30, { due: true })).plan).toEqual(
      ['10:00 due', '10:30 b', '11:00 a'],
    );
  });

  it('gives up a break, but never the length, to fit an item', () => {
    const short = day({ freeHours: [hours('10:00', '12:00')] });
    expect(place(short, item('a', 60), item('b', 60)).plan).toEqual(['10:00 a', '11:00 b']);
    expect(place(short, item('a', 60), item('b', 65)).unplaced).toEqual(['b']);
  });

  it('says what doesn’t fit in one piece, and fills the gap with what does', () => {
    const split = day({ freeHours: [hours('10:00', '12:00'), hours('14:00', '16:00')] });
    expect(place(split, item('long', 180), item('short', 30))).toMatchObject({
      plan: ['10:00 short'],
      unplaced: ['long'],
    });
  });

  it('joins free hours that touch', () => {
    const touching = day({ freeHours: [hours('11:00', '12:00'), hours('10:00', '11:00')] });
    expect(place(touching, item('a', 120)).plan).toEqual(['10:00 a']);
  });

  it('keeps morning, afternoon and evening, the evening also after your free hours', () => {
    const parts = [
      item('e', 60, { part: 'evening' }),
      item('a', 30, { part: 'afternoon' }),
      item('m', 30, { part: 'morning' }),
    ];
    expect(place(day({ freeHours: [hours('10:00', '16:00')] }), ...parts).plan).toEqual([
      '10:00 m',
      '12:00 a',
      '17:00 e',
    ]);
    // Free from 19:00 that evening, so not at 17:00.
    const late = day({ freeHours: [hours('09:00', '10:00'), hours('19:00', '23:00')] });
    expect(place(late, ...parts)).toMatchObject({ plan: ['09:00 m', '19:00 e'], unplaced: ['a'] });
  });

  it('starts nothing before now, on a 5-minute mark', () => {
    expect(place(day({ earliest: at('11:32') }), item('a', 30)).plan).toEqual(['11:35 a']);
  });

  it('never lets a ticked task push out something typed', () => {
    const short = day({ freeHours: [hours('10:00', '12:00')] });
    const overdue = { due: true, offered: true };
    expect(
      place(short, item('typed', 90), item('big', 60, overdue), item('small', 30, overdue)),
    ).toMatchObject({ plan: ['10:00 small', '10:30 typed'], unplaced: ['big'] });
  });

  it('leaves fixed times alone and says which overlap', () => {
    const lunch = day({ blocked: [hours('13:00', '14:00')] });
    expect(
      place(
        lunch,
        item('a', 60, { fixedStart: at('10:00') }),
        item('b', 60, { fixedStart: at('10:30') }),
        item('c', 30, { fixedStart: at('13:30') }),
        item('d', 30, { fixedStart: at('20:00') }),
      ),
    ).toEqual({
      plan: ['10:00 a', '10:30 b', '13:30 c', '20:00 d'],
      unplaced: [],
      overlapping: ['a', 'b', 'c'],
    });
  });

  it('runs past midnight', () => {
    const night = day({ freeHours: [{ from: at('22:00'), to: at('26:00') }] });
    expect(place(night, item('a', 150), item('b', 30)).plan).toEqual(['22:00 a', '00:40 b']);
  });
});

describe('placing over several days', () => {
  it('moves what doesn’t fit to the next day, and keeps an item on its own day', () => {
    const short = day({ freeHours: [hours('10:00', '12:00')] });
    const result = placeDays(
      [short, short],
      [
        { ...item('a', 120), day: null },
        { ...item('b', 60), day: null },
        { ...item('c', 30), day: 1 },
        { ...item('never', 150), day: null },
        { ...item('full', 120), day: 0 },
      ],
    );
    expect(result.map(({ placed }) => placed.map(({ key }) => key))).toEqual([['a'], ['b', 'c']]);
    expect(result.map(({ unplaced }) => unplaced)).toEqual([['full'], ['never']]);
  });
});
