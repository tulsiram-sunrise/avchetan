import type { ScreenTimeAdd } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { unloggedTimeQuery } from '../queries/screen-time';
import { runWrite, type WriteContext } from '../writes/actions';
import { unloggedText } from './unlogged';

const DAY = '2026-12-28';

async function setUp() {
  const { store } = await openTestStore({ start: `${DAY}T18:00:00.000Z` });
  const project = await store.write((tx) =>
    store.repos.projects.create(tx, { name: 'Engineering' }),
  );
  const time = (minutes: number, over: Partial<ScreenTimeAdd> = {}) =>
    store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        {
          loggedDate: DAY,
          hour: 9,
          app: 'Code.exe',
          appName: 'Visual Studio Code',
          projectId: project.id,
          tagPaths: [],
          activeSec: minutes * 60,
          switchCount: 1,
          maxStreakSec: 60,
          ...over,
        },
      ]),
    );
  const logged = (minutes: number | null, projectId: string | null = project.id) =>
    store.write(async (tx) => {
      const work = await store.repos.categories.findBySlug(tx, 'work');
      if (!work) throw new Error('no category');
      return store.repos.activities.create(tx, {
        categoryId: work.id,
        title: 'Reviewed a change',
        loggedDate: DAY,
        metrics: minutes === null ? {} : { duration_min: minutes },
        projectId,
        origin: 'user',
      });
    });
  const block = (from: string, to: string, minutes: number) =>
    store.write((tx) =>
      store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: DAY,
        startedAt: `${DAY}T${from}:00.000Z`,
        endedAt: `${DAY}T${to}:00.000Z`,
        activeSec: minutes * 60,
        projectId: project.id,
        app: null,
      }),
    );
  const unlogged = () => unloggedTimeQuery(store, DAY).queryFn();
  return { store, project, time, logged, block, unlogged };
}

describe('unlogged time in the brief', () => {
  it('lists a project with 30 minutes more on screen than logged, and no less', async () => {
    const { time, logged, unlogged } = await setUp();
    await logged(60);
    await time(89);
    expect(await unlogged()).toEqual([]);
    await time(1);
    const [line] = await unlogged();
    expect(line && unloggedText(line)).toBe('Engineering: 1 h 30 min on screen, 1 h logged');
  });

  it('counts the PC and the phone, and only durations logged in the project', async () => {
    const { time, logged, unlogged } = await setUp();
    await time(20);
    await time(20, { app: 'com.slack', appName: 'Slack' });
    await logged(null);
    await logged(120, null);
    const [line] = await unlogged();
    expect(line && unloggedText(line)).toBe('Engineering: 40 min on screen, no time logged');
  });

  it('leaves out time without a project, and an archived project', async () => {
    const { store, project, time, unlogged } = await setUp();
    await time(90, { projectId: null });
    await time(90);
    expect(await unlogged()).toHaveLength(1);
    await store.write((tx) => store.repos.projects.archive(tx, project.id));
    expect(await unlogged()).toEqual([]);
  });

  it('offers the blocks not logged yet, and shrinks as they are logged', async () => {
    const { store, time, block, unlogged } = await setUp();
    await time(165);
    const first = await block('10:05', '11:40', 95);
    const second = await block('14:10', '15:20', 70);
    const log = (id: string) =>
      runWrite({ store } as WriteContext, 'screen.logFocusBlock', { id, timeZone: 'UTC' });
    expect((await unlogged())[0]?.blocks.map((each) => each.id)).toEqual([first.id, second.id]);
    await log(first.id);
    expect(await unlogged()).toMatchObject([{ loggedMin: 95, blocks: [{ id: second.id }] }]);
    await log(second.id);
    expect(await unlogged()).toEqual([]);
  });
});
