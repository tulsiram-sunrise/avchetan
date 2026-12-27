import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { saveContextSettings } from '../context/settings';
import type { IconSource } from './icons';
import { createScreenRecorder } from './recorder';
import type { ScreenSession } from './sessions';

const T0 = Date.parse('2026-12-18T09:00:00.000Z');

const session = (seq: number, app: string): ScreenSession => ({
  seq,
  startedAtMs: T0 + seq * 60_000,
  endedAtMs: T0 + (seq + 1) * 60_000,
  app,
  appName: app,
  title: '',
  watching: false,
  continues: false,
});

async function setup(icons: IconSource) {
  const { store } = await openTestStore();
  let held: ScreenSession[] = [];
  const recorder = createScreenRecorder({
    store,
    timeZone: () => 'UTC',
    collector: {
      configure: async () => undefined,
      take: async () => ({ sessions: held, upTo: held.at(-1)?.seq ?? 0, dropped: 0 }),
      ack: async (upTo) => {
        held = held.filter((each) => each.seq > upTo);
      },
      forget: async () => undefined,
      icons,
    },
  });
  const record = (...sessions: ScreenSession[]) => {
    held.push(...sessions);
    return recorder.save(true);
  };
  const saved = async () => (await store.repos.appIcons.list(store.db)).map((row) => row.app);
  return { store, record, saved };
}

describe('the PC’s app icons', () => {
  it('are saved for the apps whose time was written, and never asked for the others', async () => {
    const asked: string[][] = [];
    const { store, record, saved } = await setup(async (apps) => {
      asked.push([...apps]);
      return Object.fromEntries(apps.map((app) => [app, testIconPng('a')]));
    });
    await saveContextSettings(store, { denyList: ['KeePass.exe'] });
    await store.write((tx) => store.repos.screenTime.ignoreApp(tx, 'Game.exe', 'Game'));

    await record(session(1, 'Code.exe'), session(2, 'KeePass.exe'), session(3, 'Game.exe'));

    expect(asked).toEqual([['Code.exe']]);
    expect(await saved()).toEqual(['Code.exe']);
  });

  it('come back after everything was deleted', async () => {
    const { store, record, saved } = await setup(async (apps) =>
      Object.fromEntries(apps.map((app) => [app, testIconPng('a')])),
    );
    await record(session(1, 'Code.exe'));
    await store.write((tx) => store.repos.appIcons.deleteAll(tx));
    expect(await saved()).toEqual([]);
    await record(session(2, 'Code.exe'));
    expect(await saved()).toEqual(['Code.exe']);
  });

  it('cost only themselves when they can’t be read or used', async () => {
    const broken = await setup(async () => {
      throw new Error('ipc');
    });
    expect(await broken.record(session(1, 'Code.exe'))).toMatchObject({ buckets: 1 });

    const odd = await setup(async () => ({
      'Code.exe': 'not a picture',
      'b.exe': testIconPng('b'),
    }));
    expect(await odd.record(session(1, 'Code.exe'), session(2, 'b.exe'))).toMatchObject({
      buckets: 2,
    });
    expect(await odd.saved()).toEqual(['b.exe']);
  });
});
