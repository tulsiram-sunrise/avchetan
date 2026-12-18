import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type ActionBus,
  type ActionClient,
  type ActionRequest,
  type ActionResult,
  createActionClient,
  serveActions,
} from './actions';

function memoryBus(): ActionBus {
  let onRequest: (request: ActionRequest) => void = () => {};
  let onResult: (result: ActionResult) => void = () => {};
  return {
    sendRequest: async (request) => onRequest(request),
    sendResult: async (result) => onResult(result),
    onRequest: async (handler) => {
      onRequest = handler;
      return () => {};
    },
    onResult: async (handler) => {
      onResult = handler;
      return () => {};
    },
  };
}

let store: ClientStore;
let actions: ActionClient;
const onDone = vi.fn();

beforeEach(async () => {
  onDone.mockReset();
  ({ store } = await openTestStore());
  const bus = memoryBus();
  await serveActions(store, bus, onDone);
  actions = createActionClient(bus);
});

const newTask = (title = 'Call the plumber') =>
  store.write((tx) => store.repos.tasks.create(tx, { title }));

describe('actions', () => {
  it('links a promise to a new or known person, and removes it', async () => {
    const task = await newTask('Send the schema');
    await actions.run('promise.link', {
      taskId: task.id,
      role: 'owed_to',
      person: { name: 'Rahul' },
    });
    const [rahul] = await store.people.listPeople(store.db, {
      includePrivate: true,
      today: '2026-10-26',
    });
    expect(rahul).toMatchObject({ entity: { name: 'Rahul' }, youOwe: 1 });

    const other = await newTask('Get the invoice');
    await actions.run('promise.link', {
      taskId: other.id,
      role: 'owed_by',
      person: { id: rahul?.entity.id as string },
    });
    await actions.run('promise.unlink', { taskId: task.id });
    const links = await store.people.promiseLinks(store.db);
    expect([...links.keys()]).toEqual([other.id]);
  });

  it('runs a write in the serving window and reports back', async () => {
    const task = await newTask();

    await actions.run('task.setDone', { id: task.id, done: true });

    expect((await store.queries.openTasks(store.db)).length).toBe(0);
    expect(await store.queries.completedTasks(store.db)).toMatchObject([{ id: task.id }]);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('answers with what the write returned, such as the new project and its ID', async () => {
    const made = await actions.run('project.create', { name: 'Garden shed', description: null });
    const again = await actions.run('project.create', { name: 'garden shed', description: null });

    const [project] = await store.repos.projects.listActive(store.db);
    expect(made).toMatchObject({ id: project?.id, name: 'Garden shed' });
    // The same name gives the project that has it, so a picker can use the ID either way.
    expect(again).toMatchObject({ id: project?.id });
  });

  it('reopens a task', async () => {
    const task = await newTask();
    await actions.run('task.setDone', { id: task.id, done: true });

    await actions.run('task.setDone', { id: task.id, done: false });

    expect(await store.queries.openTasks(store.db)).toMatchObject([{ id: task.id }]);
  });

  it('finishes a task with a note, partly, or cancels it; unchecking reopens it', async () => {
    const task = await newTask();
    const get = async () =>
      (
        await store.queries.tasksInGroup(store.db, { group: 'done', today: '2026-11-17', limit: 5 })
      )[0] ?? (await store.queries.openTasks(store.db))[0];

    await actions.run('task.partlyDone', { id: task.id, progressPct: 40 });
    expect(await get()).toMatchObject({ progressPct: 40, completedAt: null });

    await actions.run('task.finish', { id: task.id, note: ' Went well ' });
    expect(await get()).toMatchObject({ completionNote: 'Went well' });

    await actions.run('task.cancel', { id: task.id });
    expect(await get()).toMatchObject({ completedAt: null, completionNote: null });
    expect((await get())?.cancelledAt).not.toBeNull();

    await actions.run('task.setDone', { id: task.id, done: false });
    expect(await store.queries.openTasks(store.db)).toMatchObject([{ id: task.id }]);
  });

  it('passes a bad percentage back with its code', async () => {
    const task = await newTask();
    await expect(
      actions.run('task.partlyDone', { id: task.id, progressPct: 100 }),
    ).rejects.toMatchObject({ code: 'invalid_progress' });
  });

  it('edits only the fields it was given', async () => {
    const task = await newTask();

    await actions.run('task.edit', { id: task.id, dueDate: '2026-11-02' });

    expect(await store.queries.openTasks(store.db)).toMatchObject([
      { title: 'Call the plumber', dueDate: '2026-11-02' },
    ]);
  });

  it('can clear a due date', async () => {
    const task = await newTask();
    await actions.run('task.edit', { id: task.id, dueDate: '2026-11-02' });

    await actions.run('task.edit', { id: task.id, dueDate: null });

    expect((await store.queries.openTasks(store.db))[0]?.dueDate).toBeNull();
  });

  it('passes a validation failure back with its code', async () => {
    const task = await newTask();

    await expect(actions.run('task.edit', { id: task.id, title: '   ' })).rejects.toMatchObject({
      code: 'invalid_title',
    });
    expect(onDone).not.toHaveBeenCalled();
  });

  it('deletes a task the user made without making it a correction', async () => {
    const task = await newTask();

    await actions.run('task.delete', { id: task.id });

    expect(await store.queries.openTasks(store.db)).toEqual([]);
    expect(
      await store.queries.correctedEntries(store.db, { includePrivate: true, limit: 10 }),
    ).toEqual([]);
  });

  it('forgets an entry as a correction example', async () => {
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, { content: 'x', source: 'desktop_text', capturedTz: 'UTC' }),
    );

    await actions.run('log.forgetExample', { id: log.id });

    const [stored] = await store.queries.logsById(store.db, [log.id], { includePrivate: true });
    expect(stored?.exampleForgottenAt).not.toBeNull();
  });

  it('rejects malformed arguments', async () => {
    await expect(actions.run('task.delete', { id: '' })).rejects.toThrow();
  });

  it('rejects an unknown action', async () => {
    const run = actions.run as (name: string, args: unknown) => Promise<void>;
    await expect(run('nothing.here', {})).rejects.toMatchObject({ code: 'unknown_action' });
  });

  it('edits an entry by replacing it, keeping explicit tags and its capture time', async () => {
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'first',
        source: 'desktop_text',
        capturedTz: 'Asia/Kolkata',
      }),
    );

    await actions.run('log.editContent', { id: log.id, content: 'better #fitness' });

    const [next] = await store.queries.recentRawLogs(store.db, { limit: 5 });
    expect(next).toMatchObject({
      content: 'better #fitness',
      capturedAt: log.capturedAt,
      capturedTz: 'Asia/Kolkata',
    });
    const tags = await store.repos.tags.forTarget(store.db, 'raw_log', next?.id as string);
    expect(tags.map((tag) => tag.path)).toEqual(['fitness']);
  });

  it('ticks and unticks a chore on the day’s checklist', async () => {
    const day = store.clock.now().slice(0, 10);
    await actions.run('routine.create', {
      title: 'Water plants',
      kind: 'confirm',
      repeatRule: { freq: 'daily', start: day },
      windowStart: null,
      windowEnd: null,
      today: day,
    });
    const [made] = await store.repos.routines.daysOn(store.db, day);
    const routineId = made?.routine.id as string;

    await actions.run('routineDay.setDone', { routineId, day, done: true });
    expect((await store.repos.routines.daysOn(store.db, day))[0]?.day.status).toBe('done');

    await actions.run('routineDay.setDone', { routineId, day, done: false });
    expect((await store.repos.routines.daysOn(store.db, day))[0]?.day.status).toBe('open');
  });

  it('fails clearly when nobody answers', async () => {
    const silent: ActionBus = { ...memoryBus(), sendRequest: async () => {} };
    const client = createActionClient(silent, 5);

    await expect(client.run('task.delete', { id: 'a' })).rejects.toMatchObject({
      code: 'dock_unavailable',
    });
  });
});
