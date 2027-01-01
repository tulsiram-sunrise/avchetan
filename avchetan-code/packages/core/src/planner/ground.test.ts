import type { PlanReplyItem } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { groundReply } from './ground';

const item = (over: Partial<PlanReplyItem> = {}): PlanReplyItem => ({
  title: 'x',
  minutes: 0,
  guess: 45,
  at: '',
  part: 'none',
  day: '',
  kind: 'work',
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

  it('takes a typed length the model called its guess, once', () => {
    expect(minutes('write slides for 90 minutes', 90)).toBe(90);
    expect(minutes('clean 1 hour', 60)).toBe(60);
    expect(minutes('report 1h30', 90)).toBe(90);
    expect(minutes('report 1.5 hours', 90)).toBe(90);
    expect(minutes('nap for half an hour', 30)).toBe(30);
    expect(minutes('gym', 60)).toBe(0);
    const both = ground('report 1h, gym', [item({ minutes: 60 }), item({ guess: 60 })]);
    expect(both.items.map((each) => each.minutes)).toEqual([60, 0]);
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
