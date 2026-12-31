// @vitest-environment happy-dom
import { runWrite, saveAnalysisMode } from '@avchetan/core';
import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { emitAppEvent } from '../native/events';
import { writeContext } from '../services/actions';
import { ServicesProvider } from '../services-context';
import { TaughtSetting } from './taught-setting';
import { TeachRequestProvider } from './teach-request';

// Tauri's events, in memory.
const { listeners } = vi.hoisted(() => ({
  listeners: new Map<string, Set<(event: { payload: unknown }) => void>>(),
}));
vi.mock('@tauri-apps/api/event', () => ({
  emit: async (name: string, payload: unknown) => {
    for (const listener of listeners.get(name) ?? []) listener({ payload });
  },
  listen: async (name: string, listener: (event: { payload: unknown }) => void) => {
    const all = listeners.get(name) ?? new Set();
    listeners.set(name, all.add(listener));
    return () => all.delete(listener);
  },
}));

const GYM = {
  kind: 'shortcut',
  reason: '',
  name: 'gym',
  steps: [],
  shortcut: {
    title: 'Workout',
    category: 'health',
    project: '',
    tags: [],
    numbers: [{ key: 'duration_min', value: 60 }],
  },
};
const hubTeach = vi.fn(async (_: { input: string }): Promise<unknown> => GYM);

let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
  await saveAnalysisMode(store, 'hub');
  hubTeach.mockReset().mockResolvedValue(GYM);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    device: {
      store,
      platform: { network: { isOnline: () => true } },
      hub: { teach: hubTeach },
      words: { device: 'PC', modelsPlace: 'Settings' },
    },
    actions: {
      run: async (name: never, args: never) => {
        const result = await runWrite(writeContext(store), name, args);
        // As the dock's `logs:changed` does.
        await client.invalidateQueries();
        return result;
      },
    },
  } as unknown as AppServices;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <TeachRequestProvider initial={null}>
          <TaughtSetting />
        </TeachRequestProvider>
      </ServicesProvider>
    </QueryClientProvider>,
  );
});
afterEach(cleanup);

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const recipes = () => store.repos.recipes.list(store.db);

describe('TaughtSetting', () => {
  it('makes a command, changes its name, turns it off and deletes it', async () => {
    press('Make a command…');
    press('Save');
    expect(await screen.findByText('Give the command a name.')).toBeTruthy();
    expect(screen.getByText('Type what to log.')).toBeTruthy();

    type(/^Name/, '/leaving');
    type('Step 1: entry', 'Left the office');
    press('Add a step');
    type('Step 2: what to do', 'add_task');
    type('Step 2: task', 'Pack lunch');
    type('Step 2: due', 'tomorrow');
    press('Move Step 2 up');
    press('Save');
    await screen.findByText('Add task “Pack lunch”, due tomorrow · Log “Left the office”');

    press('Edit /leaving');
    type(/^Name/, 'home');
    press('Save');
    await screen.findByText('/home');
    expect((await recipes()).map(({ name }) => name)).toEqual(['home']);

    fireEvent.click(screen.getByLabelText('Use /home'));
    await waitFor(async () => expect((await recipes())[0]?.enabled).toBe(false));
    press('Delete /home');
    await waitFor(async () => expect(await recipes()).toEqual([]));
  });

  it('makes a shortcut, and refuses the same word twice', async () => {
    const health = seedCategoryId('health');
    const fill = async () => {
      press('Make a shortcut…');
      type(/^Word/, 'Gym');
      type(/^Activity/, 'Workout');
      await screen.findByRole('option', { name: 'Health' });
      type(/^Category/, health);
      press('Add a number');
      type('Duration value', '1h');
      press('Save');
    };
    await fill();
    await screen.findByText('Workout · Duration: 1 h · Health');
    expect((await recipes())[0]).toMatchObject({
      kind: 'shortcut',
      name: 'gym',
      body: { metrics: { duration_min: 60 }, numberMetric: 'duration_min' },
    });
    await fill();
    expect((await screen.findByRole('alert')).textContent).toMatch(/already/);
    expect(await recipes()).toHaveLength(1);
  });

  it('makes a shortcut with no number', async () => {
    press('Make a shortcut…');
    type(/^Word/, 'pill');
    type(/^Activity/, 'Took pill');
    await screen.findByRole('option', { name: 'Health' });
    type(/^Category/, seedCategoryId('health'));
    expect(screen.queryByLabelText(/^A number typed/)).toBeNull();
    press('Save');
    await screen.findByText('Took pill · Health');
    expect((await recipes())[0]).toMatchObject({ body: { metrics: {}, numberMetric: null } });
  });

  it('fills the form from the AI’s answer, tries it, and saves only on Save', async () => {
    await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'Gym',
        source: 'desktop_text',
        capturedTz: 'UTC',
      }),
    );
    type('Teach something new', 'when I type gym, log 60 minutes under health');
    press('Teach');
    await screen.findByRole('form', { name: 'New shortcut' });
    expect(hubTeach).toHaveBeenCalledWith({
      input: 'when I type gym, log 60 minutes under health',
    });
    await screen.findByText(/You wrote just “gym” once/);

    press('Try it');
    await screen.findByText('Log Workout · Duration: 1 h · Health');
    type('Try typing', 'gym 45');
    await screen.findByText('Log Workout · Duration: 45 min · Health');
    expect(await recipes()).toHaveLength(0);

    press('Save');
    await waitFor(async () => expect(await recipes()).toHaveLength(1));
  });

  it('says what the AI got wrong before anything is saved', async () => {
    const step = { do: 'open', text: 'zzzz', list: 'none', day: 'none', tag: '' };
    hubTeach.mockResolvedValue({ ...GYM, kind: 'command', name: 'sync', steps: [step] });
    type('Teach something new', '/sync opens zzzz');
    press('Teach');
    await screen.findByText('No page called “zzzz”. Choose one.');
    expect(screen.getByText(/already has \/sync/)).toBeTruthy();
    press('Save');
    expect(await recipes()).toHaveLength(0);
  });

  it('takes a wish from /teach, once, and shows why it can’t be done', async () => {
    hubTeach.mockResolvedValue({ ...GYM, kind: 'none', reason: "Avchetan can't send email" });
    press('Make a command…');
    await act(() => emitAppEvent('main:navigate', { view: 'settings', text: 'email Asha' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/can't send email/);
    expect(hubTeach).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('form', { name: 'New command' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Make a command…' })).toBeTruthy();
  });

  it('leaves a form opened while the AI reads alone, and keeps the wish', async () => {
    let answer: (reply: unknown) => void = () => {};
    hubTeach.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    type('Teach something new', 'when I type gym, log 60 minutes');
    press('Teach');
    await waitFor(() => expect(hubTeach).toHaveBeenCalledTimes(1));
    press('Make a shortcut…');
    type(/^Word/, 'pill');
    await act(async () => answer(GYM));
    await screen.findByRole('button', { name: 'Teach' });
    expect(screen.getByLabelText<HTMLInputElement>(/^Word/).value).toBe('pill');
    expect(screen.getByLabelText<HTMLInputElement>('Teach something new').value).toMatch(/gym/);
  });
});
