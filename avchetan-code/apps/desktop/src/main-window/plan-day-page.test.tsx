// @vitest-environment happy-dom
import { runWrite } from '@avchetan/core';
import { type ClientStore, planItemTitle } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays, localDate } from '@avchetan/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { writeContext } from '../services/actions';
import { ServicesProvider } from '../services-context';
import { PlanCard } from './plan-card';
import { PlanDayPage } from './plan-day-page';
import { UndoProvider } from './undo-bar';

let store: ClientStore;
let day: string;
beforeEach(async () => {
  ({ store } = await openTestStore());
  // Tomorrow, so no hour of it has passed.
  day = addDays(localDate(store.clock.now(), 'UTC'), 1);
});
afterEach(cleanup);

function show(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    actions: {
      run: async (name: never, args: never) => {
        const result = await runWrite(writeContext(store), name, args);
        await client.invalidateQueries();
        return result;
      },
    },
  } as unknown as AppServices;
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <UndoProvider>{ui}</UndoProvider>
      </ServicesProvider>
    </QueryClientProvider>,
  );
}

const planned = async () =>
  ((await store.repos.dayPlans.on(store.db, day))?.items ?? []).map(planItemTitle);
const openTasks = async () =>
  (await store.queries.openTasks(store.db)).map(({ title }) => title).sort();

async function type(title: string, minutes = '') {
  fireEvent.change(await screen.findByLabelText('What do you want to do?'), {
    target: { value: title },
  });
  fireEvent.change(screen.getByLabelText('Minutes (optional)'), { target: { value: minutes } });
  fireEvent.click(screen.getByRole('button', { name: 'Add' }));
}

describe('Plan my day', () => {
  it('plans typed items and a ticked task, saves them, and Undo takes it all back', async () => {
    await store.write((tx) =>
      store.repos.tasks.create(tx, { title: 'Order the seeds', dueDate: day }),
    );
    const onDone = vi.fn();
    show(
      <>
        <PlanDayPage requestedDay={day} onDone={onDone} />
        <PlanCard day={day} today={day} onPlan={() => undefined} />
      </>,
    );
    await type('Report', '120');
    await type('Walk', '30');
    fireEvent.change(screen.getByLabelText('What Walk is'), { target: { value: 'break' } });
    fireEvent.click(screen.getByLabelText(/Order the seeds/));
    const preview = within(screen.getByRole('region', { name: 'The plan' }));
    // The due task comes first, then the order typed, with a break after two hours.
    for (const time of ['09:00–09:30', '09:30–11:30', '11:40–12:10']) preview.getByText(time);
    preview.getByText('~ a guess');

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalledWith(day));
    expect(await planned()).toEqual(['Order the seeds', 'Report', 'Walk']);
    expect(await openTasks()).toEqual(['Order the seeds', 'Report']);
    const card = within(await screen.findByRole('region', { name: 'Plan' }));
    card.getByText(/0 of 3 done/);

    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await planned()).toEqual([]));
    expect(await openTasks()).toEqual(['Order the seeds']);
  });

  it('says what doesn’t fit and lets it go to another day', async () => {
    show(<PlanDayPage requestedDay={day} onDone={() => undefined} />);
    await type('Report', '60');
    await type('Clean the garage', '480');
    const left = within(screen.getByRole('region', { name: 'Didn’t fit' }));
    fireEvent.click(left.getByRole('button', { name: 'Another day for Clean the garage' }));
    fireEvent.click(left.getByRole('button', { name: 'OK' }));
    expect(screen.queryByRole('region', { name: 'Didn’t fit' })).toBeNull();
    screen.getByText(/new task due/);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(async () => expect(await openTasks()).toEqual(['Clean the garage', 'Report']));
    expect(await planned()).toEqual(['Report']);
  });

  it('keeps a time you set, moves items, and can’t save an empty plan', async () => {
    show(<PlanDayPage requestedDay={day} onDone={() => undefined} />);
    await screen.findByLabelText('What do you want to do?');
    const save = screen.getByRole('button', { name: 'Save' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    await type('A', '30');
    await type('B', '30');
    const rows = () =>
      screen.getAllByLabelText(/^Name of/).map((field) => (field as HTMLInputElement).value);
    fireEvent.click(screen.getByRole('button', { name: 'Move B up' }));
    expect(rows()).toEqual(['B', 'A']);
    const time = screen.getByLabelText('Time of B');
    fireEvent.change(time, { target: { value: '15:00' } });
    // Only leaving the field moves it.
    expect(rows()).toEqual(['B', 'A']);
    fireEvent.blur(time);
    expect(rows()).toEqual(['A', 'B']);
    screen.getByText('15:00–15:30');
    expect(save.disabled).toBe(false);
  });
});
