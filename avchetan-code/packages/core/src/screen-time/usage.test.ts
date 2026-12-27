import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { ContextRuleInput } from '../context/rules';
import { readUsage, type UsageEvent, type UsageOptions, type UsageState } from './usage';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;
/** 2026-12-18 10:00 UTC. */
const T0 = Date.parse('2026-12-18T10:00:00.000Z');
const PROJECT = '01900000-0000-7000-8000-00000000000a';

const at = (min: number) => T0 + min * MIN;
const front = (app: string, min: number): UsageEvent => ({ kind: 'front', app, atMs: at(min) });
const off = (min: number): UsageEvent => ({ kind: 'off', atMs: at(min) });

const fresh: UsageState = { readUntilMs: T0, front: null };

const options = (untilMin: number, over: Partial<UsageOptions> = {}): UsageOptions => ({
  untilMs: at(untilMin),
  timeZone: 'UTC',
  notCounted: ['com.phone.home', 'app.avchetan'],
  ignoredApps: [],
  rules: [],
  labels: { 'com.slack': 'Slack', 'com.maps': 'Maps' },
  ...over,
});

/** `app@hour` → minutes, to compare at a glance. */
const minutes = (read: { buckets: { app: string; hour: number; activeSec: number }[] }) =>
  Object.fromEntries(read.buckets.map((b) => [`${b.app}@${b.hour}`, b.activeSec / 60]));

describe('readUsage', () => {
  it('counts an app from when it comes to the front until another does', () => {
    const read = readUsage([front('com.slack', 5), front('com.maps', 15)], fresh, options(20));
    expect(minutes(read)).toEqual({ 'com.slack@10': 10, 'com.maps@10': 5 });
    expect(read.buckets[0]).toMatchObject({
      loggedDate: '2026-12-18',
      appName: 'Slack',
      contextName: null,
      projectId: null,
      switchCount: 1,
      maxStreakSec: 600,
    });
    expect(read.state).toMatchObject({ readUntilMs: at(20), front: 'com.maps' });
    expect(read.gap).toBeNull();
  });

  it('splits a visit at the hour and at midnight, in local time', () => {
    const read = readUsage([front('com.slack', 50), off(80)], fresh, options(90));
    expect(minutes(read)).toEqual({ 'com.slack@10': 10, 'com.slack@11': 20 });

    // 18:30 UTC is midnight in India.
    const late = readUsage(
      [front('com.slack', 500), off(520)],
      fresh,
      options(530, { timeZone: 'Asia/Kolkata' }),
    );
    expect(late.buckets.map((b) => [b.loggedDate, b.hour, b.activeSec / 60])).toEqual([
      ['2026-12-18', 23, 10],
      ['2026-12-19', 0, 10],
    ]);
  });

  it('stops at screen off, and starts another visit when the app is back', () => {
    const read = readUsage(
      [front('com.slack', 0), off(10), front('com.slack', 30), off(35)],
      fresh,
      options(40),
    );
    expect(minutes(read)).toEqual({ 'com.slack@10': 15 });
    expect(read.buckets[0]).toMatchObject({ switchCount: 2, maxStreakSec: 600 });
    expect(read.state.front).toBeNull();
  });

  it('keeps one visit going through the screens of one app', () => {
    const read = readUsage(
      [front('com.slack', 0), front('com.slack', 4), front('com.slack', 8), off(10)],
      fresh,
      options(10),
    );
    expect(read.buckets).toHaveLength(1);
    expect(read.buckets[0]).toMatchObject({ switchCount: 1, maxStreakSec: 600 });
  });

  it("never counts the home screen, Android's own screens, Avchetan or an ignored app", () => {
    const read = readUsage(
      [
        front('com.slack', 0),
        front('com.phone.home', 5),
        front('com.android.systemui', 10),
        front('app.avchetan', 15),
        front('com.game', 20),
      ],
      fresh,
      options(30, { ignoredApps: ['COM.Game'] }),
    );
    expect(minutes(read)).toEqual({ 'com.slack@10': 5 });
    // Not even as the app in front, which is kept on the phone.
    expect(read.state.front).toBeNull();
  });

  it('gives an app rule’s project and tags, and leaves title rules out', () => {
    const rule = (over: Partial<ContextRuleInput>): ContextRuleInput => ({
      id: 'r1',
      appPattern: 'com.slack',
      titlePattern: null,
      projectId: PROJECT,
      tagPaths: ['work'],
      ...over,
    });
    const events = [front('com.slack', 0), front('com.maps', 10), off(20)];
    const { buckets } = readUsage(
      events,
      fresh,
      options(20, {
        rules: [rule({}), rule({ id: 'r2', appPattern: 'com.maps', titlePattern: 'home' })],
      }),
    );
    expect(buckets.map((b) => [b.app, b.projectId, b.tagPaths])).toEqual([
      ['com.slack', PROJECT, ['work']],
      ['com.maps', null, []],
    ]);
  });

  it('shows the package name of an app without a label', () => {
    const { buckets } = readUsage([front('com.unknown', 0)], fresh, options(5));
    expect(buckets[0]?.appName).toBe('com.unknown');
  });
});

describe('reading again', () => {
  it('goes on with the app that was in front, as the same visit', () => {
    const first = readUsage([front('com.slack', 0)], fresh, options(10));
    const second = readUsage([off(25)], first.state, options(30));
    expect(minutes(second)).toEqual({ 'com.slack@10': 15 });
    expect(second.buckets[0]?.switchCount).toBe(0);
  });

  it('adds only what is new when the hour is read again from its start', () => {
    const events = [front('com.slack', 0), front('com.maps', 5)];
    const first = readUsage(events, fresh, options(10));
    const again = readUsage([...events, off(12)], first.state, options(20));
    expect(minutes(again)).toEqual({ 'com.maps@10': 2 });
  });

  it('counts an event at the very moment of a read once', () => {
    const first = readUsage([front('com.slack', 0), front('com.maps', 10)], fresh, options(10));
    expect(minutes(first)).toEqual({ 'com.slack@10': 10 });
    const second = readUsage([front('com.maps', 10)], first.state, options(15));
    expect(minutes(second)).toEqual({ 'com.maps@10': 5 });
    expect(second.buckets[0]?.switchCount).toBe(1);
  });

  it('adds nothing and goes on from now when the clock was put back', () => {
    const state = { readUntilMs: at(60), front: 'com.slack' };
    const read = readUsage([], state, options(0));
    expect(read).toEqual({
      buckets: [],
      gap: null,
      state: { readUntilMs: T0, front: 'com.slack' },
    });
  });

  it('gives the same time however the reads are cut', () => {
    const app = fc.constantFrom('com.slack', 'com.maps', 'com.phone.home', null);
    const event = fc.tuple(fc.integer({ min: 0, max: 5 * 3600 }), app);
    const cuts = fc.array(fc.integer({ min: 1, max: 5 * 3600 - 1 }), { maxLength: 6 });
    const secondsOf = (reads: ReturnType<typeof readUsage>[]) => {
      const sums = new Map<string, number>();
      for (const { app: name, hour, activeSec } of reads.flatMap((read) => read.buckets)) {
        const key = `${name}@${hour}`;
        sums.set(key, (sums.get(key) ?? 0) + activeSec);
      }
      return Object.fromEntries([...sums].sort());
    };
    fc.assert(
      fc.property(fc.uniqueArray(event, { selector: ([s]) => s }), cuts, (raw, cutAt) => {
        const events = raw.map(([sec, name]): UsageEvent => {
          const atMs = T0 + sec * 1000;
          return name ? { kind: 'front', app: name, atMs } : { kind: 'off', atMs };
        });
        const whole = readUsage(events, fresh, options(300));
        let state = fresh;
        const parts = [...new Set(cutAt), 5 * 3600]
          .sort((a, b) => a - b)
          .map((sec) => {
            const from = state.readUntilMs;
            const read = readUsage(
              events.filter((e) => e.atMs >= from),
              state,
              { ...options(0), untilMs: T0 + sec * 1000 },
            );
            state = read.state;
            return read;
          });
        expect(secondsOf(parts)).toEqual(secondsOf([whole]));
        expect(state).toEqual(whole.state);
      }),
    );
  });
});

describe('time Android has forgotten', () => {
  const now = 20 * 24 * 60; // 20 days on, in minutes

  it('says from when to when, and does not stretch the last app over it', () => {
    const state = { readUntilMs: T0, front: 'com.slack' };
    const read = readUsage([front('com.maps', now - 60), off(now - 30)], state, options(now));
    expect(read.gap).toEqual({ fromMs: T0, toMs: at(now) - 7 * DAY });
    expect(read.buckets.every((b) => b.app === 'com.maps')).toBe(true);
    expect(read.buckets.reduce((sum, b) => sum + b.activeSec, 0)).toBe(30 * 60);
  });

  it('ends the gap where the events start, when Android kept more than a week', () => {
    const start = 9 * 24 * 60;
    const read = readUsage([front('com.maps', start), off(start + 5)], fresh, options(now));
    expect(read.gap).toEqual({ fromMs: T0, toMs: at(start) });
    expect(read.buckets.reduce((sum, b) => sum + b.activeSec, 0)).toBe(5 * 60);
  });

  it('is not a gap within the week, or when less than a day is missing', () => {
    expect(readUsage([], fresh, options(6 * 24 * 60)).gap).toBeNull();
    expect(readUsage([], fresh, options(7 * 24 * 60 + 60)).gap).toBeNull();
  });
});
