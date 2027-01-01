import type { PlanReplyItem } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { groundReply } from './ground';

const item = (over: Partial<PlanReplyItem> = {}): PlanReplyItem => ({
  title: 'x',
  minutes: 0,
  guess: 45,
  at: '',
  until: '',
  part: 'none',
  day: '',
  kind: 'work',
  weekdays: [],
  hours: 'none',
  ...over,
});
/** A Wednesday. */
const TODAY = '2026-10-28';
const ground = (words: string, items: PlanReplyItem[], days: string[] = []) =>
  groundReply({ kind: 'day_plan', days, free: [], items }, words, TODAY);
const at = (words: string, time: string) => ground(words, [item({ at: time })]).items[0]?.at;
const minutes = (words: string, guess: number) =>
  ground(words, [item({ guess })]).items[0]?.minutes;

describe('checking a reading against the words', () => {
  it('drops a start time nobody typed', () => {
    expect(at('write slides for 90 minutes', '09:00')).toBe('');
    for (const [words, time] of [
      ['dentist at 3pm', '15:00'],
      ['call Mum at 20:30', '20:30'],
      ['train at 0830', '08:30'],
      ['lunch at noon', '12:00'],
      ['film at eight', '20:00'],
      ['party at 12', '00:00'],
    ] as const) {
      expect(at(words, time)).toBe(time);
    }
  });

  it('gives a time only to the thing it was typed for', () => {
    const times = (words: string, titles: string[], time: string) =>
      ground(
        words,
        titles.map((title) => item({ title, at: time })),
      ).items.map((each) => each.at);
    const three = ['write report', 'gym', 'call the bank'];
    expect(
      times('free 10 to 6: write report 2h, gym 1h at 5pm, call the bank', three, '17:00'),
    ).toEqual(['', '17:00', '']);
    // The time stands alone, or the title isn't in the words: nothing says whose it is.
    expect(times('at 5pm, gym', ['gym'], '17:00')).toEqual(['17:00']);
    expect(times('gym at 5pm, ring mum', ['gym', 'Call Mum'], '17:00')).toEqual(['17:00', '17:00']);
  });

  it('drops minutes nobody typed', () => {
    expect(at('sleep by 11', '23:30')).toBe('23:00');
    expect(at('sleep at half past 11', '23:30')).toBe('23:30');
    expect(at('train at 830', '08:30')).toBe('08:30');
  });

  it('takes a length that stands beside the item', () => {
    const read = ground('today: 25 minutes of piano, nap, 2 hours on the tax forms', [
      item({ title: 'piano', guess: 150 }),
      item({ title: 'nap', guess: 25 }),
      item({ title: 'the tax forms', guess: 90 }),
    ]);
    expect(read.items.map((each) => each.minutes)).toEqual([25, 0, 120]);
  });

  it('takes a typed length the model called its guess, once', () => {
    expect(minutes('write slides for 90 minutes', 90)).toBe(90);
    expect(minutes('clean 1 hour', 60)).toBe(60);
    expect(minutes('report 1h30', 90)).toBe(90);
    expect(minutes('report 1.5 hours', 90)).toBe(90);
    expect(minutes('nap for half an hour', 30)).toBe(30);
    expect(minutes('gym', 60)).toBe(0);
    const both = ground('report 1h, gym', [item({ minutes: 60 }), item({ guess: 60 })]);
    expect(both.items.map((each) => each.minutes)).toEqual([60, 0]);
    const swim = item({ guess: 60, at: '07:00', until: '08:00' });
    const after = ground('swim 7 to 8, clean 1 hour', [swim, item({ guess: 60 })]);
    expect(after.items.map((each) => each.minutes)).toEqual([0, 60]);
  });

  it('keeps a typed length when the end the model gave was never typed', () => {
    const read = ground('read 30 min', [item({ title: 'read', guess: 30, until: '00:00' })]);
    expect(read.items[0]).toMatchObject({ minutes: 30, until: '' });
  });

  it('takes one pm for both ends, unless the first number is the larger', () => {
    const from = (words: string, start: string, end: string) =>
      groundReply(
        { kind: 'day_plan', days: [], free: [{ from: start, to: end }], items: [] },
        words,
        TODAY,
      ).free[0]?.from;
    expect(from('free 7 to 9 pm', '07:00', '21:00')).toBe('19:00');
    expect(from('free 7:30-9pm', '07:30', '21:00')).toBe('19:30');
    expect(from('free 12 to 2 p.m', '12:00', '14:00')).toBe('12:00');
    expect(from('free 10 to 6 pm', '10:00', '18:00')).toBe('10:00');
    expect(from('free 8 am to 9 pm', '08:00', '21:00')).toBe('08:00');
    expect(from('free 7 to 21', '07:00', '21:00')).toBe('07:00');
    const yoga = ground('yoga 6 to 7 pm', [item({ at: '06:00', until: '19:00' })]);
    expect(yoga.items[0]).toMatchObject({ at: '18:00', until: '19:00' });
  });

  it('leaves the day alone when today wasn’t said', () => {
    expect(ground('gym', [item()], ['today']).days).toEqual([]);
    expect(ground('gym tonight', [item()], ['today']).days).toEqual(['today']);
    const named = ground('gym', [item({ day: 'wednesday' })], ['wednesday', TODAY]);
    expect(named).toMatchObject({ days: [], items: [{ day: '' }] });
    expect(ground('wednesday: gym', [item()], ['wednesday']).days).toEqual(['wednesday']);
    expect(ground('on the 28th, gym', [item()], [TODAY]).days).toEqual([TODAY]);
    expect(ground('gym', [item()], ['tomorrow']).days).toEqual(['tomorrow']);
  });
});
