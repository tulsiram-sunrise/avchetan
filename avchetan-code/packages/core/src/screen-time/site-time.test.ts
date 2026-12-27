import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { runWrite, type WriteContext } from '../writes/actions';
import { createScreenRecorder } from './recorder';
import type { ScreenSession } from './sessions';
import { saveScreenTimeSettings } from './settings';
import { SITE_TIME_SETTING } from './site-time';

/** Minutes per work site (screen-time-goals.md §3): what is kept, and when it goes. */

const MIN = 60_000;
const DAY = '2026-12-18';
const T0 = Date.parse(`${DAY}T09:00:00.000Z`);
const GITHUB = 'Secret plan · acme/shop · GitHub - Google Chrome';

let seq = 0;
function session(title: string, from: number, to: number, app = 'chrome.exe'): ScreenSession {
  seq += 1;
  return {
    seq,
    startedAtMs: T0 + from * MIN,
    endedAtMs: T0 + to * MIN,
    app,
    appName: app,
    title,
    watching: false,
    continues: false,
  };
}

function recorderOf(store: ClientStore, held: ScreenSession[]) {
  return createScreenRecorder({
    store,
    collector: {
      configure: async () => undefined,
      take: async () => ({ sessions: held, upTo: held.at(-1)?.seq ?? 0, dropped: 0 }),
      ack: async () => {
        held = [];
      },
      forget: async () => undefined,
      icons: async () => ({}),
    },
    timeZone: () => 'UTC',
  });
}

async function recorded(sessions: ScreenSession[]) {
  const { store } = await openTestStore();
  await saveScreenTimeSettings(store, { enabled: true });
  const recorder = recorderOf(store, sessions);
  await recorder.save(true);
  const context: WriteContext = { store, today: () => DAY, textSource: 'desktop_text' };
  return { store, recorder, context };
}

const kept = (store: ClientStore) => SITE_TIME_SETTING.load(store.db);

describe('site time', () => {
  it('keeps a listed site and its seconds by hour, and nothing else of the title', async () => {
    const { store } = await recorded([
      session(GITHUB, 30, 80),
      session('My salary - Online bank - Google Chrome', 80, 100),
      session('Plan · GitHub - Google Chrome (Incognito)', 100, 120),
      session('GitHub', 120, 140, 'Code.exe'),
    ]);

    const row = { loggedDate: DAY, app: 'chrome.exe', site: 'GitHub' };
    expect(await kept(store)).toEqual([
      { ...row, hour: 9, activeSec: 1800 },
      { ...row, hour: 10, activeSec: 1200 },
    ]);
    const buckets = await store.repos.screenTime.listBuckets(store.db, DAY, DAY);
    expect(JSON.stringify(buckets)).not.toMatch(/GitHub|Secret|salary/);
  });

  it('adds up over saves, and leaves out time that has a project', async () => {
    const { store, context } = await recorded([session(GITHUB, 0, 20)]);
    await recorderOf(store, [session(GITHUB, 20, 40)]).save(true);
    const project = await store.write((tx) => store.repos.projects.create(tx, { name: 'Shop' }));
    await runWrite(context, 'project.setRecognitionWords', {
      projectId: project.id,
      words: ['acme/shop'],
    });
    await recorderOf(store, [session(GITHUB, 40, 55)]).save(true);

    expect((await kept(store)).map((row) => row.activeSec)).toEqual([2400]);
  });

  it('keeps nothing while the switch or screen time is off, and turning either off deletes', async () => {
    for (const off of [{ suggestSites: false }, { enabled: false }]) {
      const { store } = await recorded([session(GITHUB, 0, 20)]);
      expect(await kept(store)).toHaveLength(1);
      await saveScreenTimeSettings(store, off);
      expect(await kept(store)).toEqual([]);
      // The last stretch is still saved after turning screen time off.
      await recorderOf(store, [session(GITHUB, 20, 40)]).save(true);
      expect(await kept(store)).toEqual([]);
    }
  });

  it('goes with a deleted day, range, everything, an ignored app, or the last hour', async () => {
    const later = '2026-12-19';
    const deletions: [name: string, left: number, run: (context: WriteContext) => unknown][] = [
      ['another day', 1, (c) => runWrite(c, 'screen.deleteDay', { day: later })],
      ['the day', 0, (c) => runWrite(c, 'screen.deleteDay', { day: DAY })],
      ['a later range', 1, (c) => runWrite(c, 'screen.deleteRange', { from: later, to: later })],
      ['the range', 0, (c) => runWrite(c, 'screen.deleteRange', { from: DAY, to: later })],
      ['everything', 0, (c) => runWrite(c, 'screen.deleteRange', { everything: true })],
      [
        'the app',
        0,
        (c) => runWrite(c, 'screen.ignoreApp', { app: 'Chrome.exe', appName: 'Chrome' }),
      ],
      [
        'another app',
        1,
        (c) => runWrite(c, 'screen.ignoreApp', { app: 'Code.exe', appName: 'Code' }),
      ],
    ];
    for (const [name, left, run] of deletions) {
      const { store, context } = await recorded([session(GITHUB, 0, 20)]);
      await run(context);
      expect(await kept(store), name).toHaveLength(left);
    }
    const { store, recorder } = await recorded([session(GITHUB, 0, 20), session(GITHUB, 180, 200)]);
    await recorder.forgetLastHour('2026-12-18T12:30:00.000Z');
    expect((await kept(store)).map((row) => row.hour)).toEqual([9]);
  });

  it('goes after 7 days, and with hours deleted on another device', async () => {
    const { store, recorder } = await recorded([session(GITHUB, 0, 20)]);
    await recorder.configure('2026-12-24T09:00:00.000Z');
    expect(await kept(store)).toHaveLength(1);
    await recorder.configure('2026-12-25T00:00:00.000Z');
    expect(await kept(store)).toEqual([]);

    const other = await recorded([session(GITHUB, 0, 20)]);
    await other.store.write((tx) => other.store.repos.screenTime.deleteDays(tx, DAY, DAY));
    await other.recorder.configure('2026-12-18T12:00:00.000Z');
    expect(await kept(other.store)).toEqual([]);
  });
});
