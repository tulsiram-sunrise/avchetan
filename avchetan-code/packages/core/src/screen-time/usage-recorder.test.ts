import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import type { UsageEvent } from './usage';
import { createUsageRecorder, USAGE_GAP_SETTING, type UsagePort } from './usage-recorder';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const T0 = Date.parse('2026-12-27T10:00:00.000Z');

const front = (app: string, min: number): UsageEvent => ({
  kind: 'front',
  app,
  atMs: T0 + min * MIN,
});
const off = (min: number): UsageEvent => ({ kind: 'off', atMs: T0 + min * MIN });

async function setup(over: Partial<UsagePort> = {}) {
  const { store } = await openTestStore({ start: '2026-12-27T10:00:00.000Z' });
  const phone = { nowMs: T0, access: true, events: [] as UsageEvent[] };
  const recorder = createUsageRecorder({
    store,
    timeZone: () => 'UTC',
    nowMs: () => phone.nowMs,
    usage: {
      hasAccess: () => phone.access,
      events: async (from, until) =>
        phone.events.filter((event) => event.atMs >= from && event.atMs < until),
      notCounted: async () => ['com.phone.home', 'app.avchetan'],
      labels: async (apps) =>
        Object.fromEntries(apps.map((app) => [app, app === 'com.slack' ? 'Slack' : app])),
      icons: async (apps) => Object.fromEntries(apps.map((app) => [app, testIconPng('a')])),
      ...over,
    },
  });
  const saved = async () =>
    (await store.repos.screenTime.listBuckets(store.db, '2026-01-01', '2027-12-31')).map((row) => [
      row.appName,
      row.activeSec / 60,
    ]);
  const at = (min: number) => {
    phone.nowMs = T0 + min * MIN;
  };
  return { store, phone, recorder, saved, at };
}

describe('phone usage recorder', () => {
  it('records nothing until it is turned on, and nothing from before', async () => {
    const { phone, recorder, saved, at } = await setup();
    phone.events = [front('com.slack', 0), off(10), front('com.slack', 25), off(30)];
    at(20);
    expect(await recorder.read()).toMatchObject({ status: 'off', buckets: 0 });
    await recorder.setEnabled(true);
    at(40);
    expect(await recorder.read()).toMatchObject({ status: 'read', buckets: 1 });
    expect(await saved()).toEqual([['Slack', 5]]);
  });

  it('adds only new time however often it reads, with this phone’s device ID', async () => {
    const { store, phone, recorder, saved, at } = await setup();
    await recorder.setEnabled(true);
    phone.events = [front('com.slack', 1), off(21)];
    // Longer than a visit that waits to follow a project (10 min).
    at(12);
    // Asked twice at once, as the background task and opening the app can.
    await Promise.all([recorder.read(), recorder.read()]);
    expect(await saved()).toEqual([['Slack', 11]]);
    at(30);
    await recorder.read();
    await recorder.read();
    expect(await saved()).toEqual([['Slack', 20]]);
    const [row] = await store.repos.screenTime.listBuckets(store.db, '2026-12-27', '2026-12-27');
    expect(row?.deviceId).toBe(store.deviceId);
  });

  it('leaves out password managers, the home screen and ignored apps, with their icons', async () => {
    const { store, phone, recorder, saved, at } = await setup();
    await recorder.setEnabled(true);
    await store.write((tx) => store.repos.screenTime.ignoreApp(tx, 'com.game', 'Game'));
    phone.events = [
      front('com.x8bit.bitwarden', 0),
      front('com.phone.home', 5),
      front('com.game', 10),
      front('com.slack', 15),
      off(20),
    ];
    at(30);
    await recorder.read();
    expect(await saved()).toEqual([['Slack', 5]]);
    const icons = await store.repos.appIcons.list(store.db);
    expect(icons.map((icon) => icon.app)).toEqual(['com.slack']);
  });

  it('never records what came while usage access was off, though Android kept it', async () => {
    const { phone, recorder, saved, at } = await setup();
    await recorder.setEnabled(true);
    phone.events = [front('com.slack', 5), off(10)];
    phone.access = false;
    at(20);
    expect(await recorder.read()).toMatchObject({ status: 'no_access', buckets: 0 });
    // Used again after that check, and only then allowed.
    phone.events.push(front('com.slack', 25), off(28));
    phone.access = true;
    at(30);
    await recorder.read();
    expect(await saved()).toEqual([]);
    phone.events.push(front('com.slack', 31), off(34));
    at(35);
    await recorder.read();
    expect(await saved()).toEqual([['Slack', 3]]);
  });

  it('keeps the time until it is turned off, and never what came while it was off', async () => {
    const { phone, recorder, saved, at } = await setup();
    await recorder.setEnabled(true);
    phone.events = [front('com.slack', 0), off(50)];
    at(10);
    await recorder.setEnabled(false);
    at(30);
    await recorder.setEnabled(true);
    at(60);
    await recorder.read();
    // 0–10 and 30–50: the app still open when it was turned on again counts from then.
    expect(await saved()).toEqual([['Slack', 30]]);
  });

  it('keeps the time when an icon can’t be used or read', async () => {
    const bad = await setup({ icons: async () => ({ 'com.slack': 'not a png' }) });
    const failing = await setup({ icons: () => Promise.reject(new Error('android')) });
    for (const { store, phone, recorder, saved, at } of [bad, failing]) {
      await recorder.setEnabled(true);
      phone.events = [front('com.slack', 0), off(5)];
      at(10);
      expect((await recorder.read()).status).toBe('read');
      expect(await saved()).toEqual([['Slack', 5]]);
      expect(await store.repos.appIcons.list(store.db)).toEqual([]);
    }
  });

  it('remembers a stretch Android had forgotten', async () => {
    const { store, phone, recorder } = await setup();
    await recorder.setEnabled(true);
    phone.nowMs = T0 + 20 * DAY;
    await recorder.read();
    expect(await USAGE_GAP_SETTING.load(store.db)).toEqual({ fromMs: T0, toMs: T0 + 13 * DAY });
  });

  it('writes nothing, and tries the same time again, when Android hands over nonsense', async () => {
    let broken = true;
    const events = [front('com.slack', 0), off(5)];
    const { recorder, saved, at } = await setup({
      events: async () => (broken ? [{ kind: 'front' }] : events),
    });
    await recorder.setEnabled(true);
    at(10);
    await expect(recorder.read()).rejects.toThrow();
    broken = false;
    await recorder.read();
    expect(await saved()).toEqual([['Slack', 5]]);
  });
});
