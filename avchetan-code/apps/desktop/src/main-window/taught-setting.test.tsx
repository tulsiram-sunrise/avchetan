// @vitest-environment happy-dom
import { runWrite } from '@avchetan/core';
import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppServices } from '../app-services';
import { writeContext } from '../services/actions';
import { ServicesProvider } from '../services-context';
import { TaughtSetting } from './taught-setting';

let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = {
    store,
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
        <TaughtSetting />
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
});
