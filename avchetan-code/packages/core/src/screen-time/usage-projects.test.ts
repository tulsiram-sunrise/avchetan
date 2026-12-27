import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import type { ContextRuleInput } from '../context/rules';
import { readUsage, type UsageEvent, type UsageOptions, type UsageState } from './usage';
import { createUsageRecorder } from './usage-recorder';

const MIN = 60_000;
const T0 = Date.parse('2026-12-27T10:00:00.000Z');
const at = (min: number) => T0 + min * MIN;
const front = (app: string, min: number): UsageEvent => ({ kind: 'front', app, atMs: at(min) });
const off = (min: number): UsageEvent => ({ kind: 'off', atMs: at(min) });

const rule: ContextRuleInput = {
  id: 'r',
  appPattern: 'slack.exe',
  titlePattern: null,
  projectId: 'eng',
  tagPaths: [],
};
const options = (untilMin: number): UsageOptions => ({
  untilMs: at(untilMin),
  timeZone: 'UTC',
  notCounted: [],
  ignoredApps: [],
  rules: [rule],
  labels: { 'com.slack': 'Slack', 'com.android.chrome': 'Chrome' },
  follow: { apps: ['com.android.chrome'], maxMs: 10 * MIN, gapMs: 10 * MIN },
});

/** Reads at each of `untils`, as the background task does; the whole day's minutes by project. */
function readAll(events: UsageEvent[], untils: number[]) {
  let state: UsageState = { readUntilMs: T0, front: null };
  const minutes: Record<string, number> = {};
  for (const until of untils) {
    // The same window the recorder asks Android for.
    const asked = events.filter(
      (event) => event.atMs >= state.readUntilMs - 60 * MIN && event.atMs < at(until),
    );
    const read = readUsage(asked, state, options(until));
    state = read.state;
    for (const bucket of read.buckets) {
      const key = `${bucket.appName}/${bucket.projectId ?? 'none'}`;
      minutes[key] = (minutes[key] ?? 0) + bucket.activeSec / 60;
    }
  }
  return minutes;
}

describe('projects on the phone', () => {
  it('gives the phone’s app the PC rule’s project, and a short visit after it the same', () => {
    const events = [front('com.slack', 0), front('com.android.chrome', 5), off(9)];
    expect(readAll(events, [20])).toEqual({ 'Slack/eng': 5, 'Chrome/eng': 4 });
  });

  it('counts a visit cut by reads once, and judges it whole', () => {
    const short = [front('com.slack', 0), front('com.android.chrome', 5), off(13)];
    expect(readAll(short, [7, 9, 20])).toEqual({ 'Slack/eng': 5, 'Chrome/eng': 8 });
    const long = [front('com.slack', 0), front('com.android.chrome', 5), off(45)];
    expect(readAll(long, [7, 20, 30, 50])).toEqual({ 'Slack/eng': 5, 'Chrome/none': 40 });
  });

  it('follows nothing after a long break', () => {
    const events = [front('com.slack', 0), off(5), front('com.android.chrome', 50), off(55)];
    expect(readAll(events, [70])).toEqual({ 'Slack/eng': 5, 'Chrome/none': 5 });
    // The same when a read falls inside the break.
    expect(readAll(events, [20, 70])).toEqual({ 'Slack/eng': 5, 'Chrome/none': 5 });
  });

  it('keeps following across the recorder’s reads', async () => {
    const { store } = await openTestStore({ start: '2026-12-27T10:00:00.000Z' });
    const project = await store.write((tx) =>
      store.repos.projects.create(tx, { name: 'Engineering' }),
    );
    await store.write((tx) =>
      store.repos.contextRules.create(tx, {
        ...rule,
        tagPaths: [],
        projectId: project.id,
        enabled: true,
      }),
    );
    let nowMs = T0;
    const events = [front('com.slack', 0), front('com.android.chrome', 5), off(9)];
    const recorder = createUsageRecorder({
      store,
      timeZone: () => 'UTC',
      nowMs: () => nowMs,
      usage: {
        hasAccess: () => true,
        events: async (from, until) =>
          events.filter((event) => event.atMs >= from && event.atMs < until),
        notCounted: async () => [],
        labels: async () => ({ 'com.slack': 'Slack', 'com.android.chrome': 'Chrome' }),
        icons: async () => ({}),
      },
    });
    await recorder.setEnabled(true);
    for (const until of [7, 20]) {
      nowMs = at(until);
      await recorder.read();
    }
    const rows = await store.repos.screenTime.listBuckets(store.db, '2026-12-27', '2026-12-27');
    expect(rows.map((row) => [row.appName, row.projectId, row.activeSec / 60]).sort()).toEqual([
      ['Chrome', project.id, 4],
      ['Slack', project.id, 5],
    ]);
  });
});
