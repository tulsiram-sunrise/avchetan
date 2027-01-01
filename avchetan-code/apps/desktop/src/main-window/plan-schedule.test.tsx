// @vitest-environment happy-dom
import { runWrite, saveAnalysisMode } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays, localDate } from '@avchetan/shared';
import { FakeNetworkMonitor } from '@avchetan/shared/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { writeContext } from '../services/actions';
import { ServicesProvider } from '../services-context';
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

const hubPlan = vi.fn();

function show(ui: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    device: {
      store,
      platform: { network: new FakeNetworkMonitor(true) },
      hub: { plan: hubPlan },
      timeZone: () => 'UTC',
      words: { device: 'PC', modelsPlace: 'Settings → AI → AI models' },
    },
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

describe('a regular schedule', () => {
  it('reads a routine that repeats into routines, saved and undone at once', async () => {
    await saveAnalysisMode(store, 'hub');
    await runWrite(writeContext(store), 'routine.addStarters', { keys: ['sleep'], today: day });
    const read = {
      minutes: 0,
      guess: 60,
      at: '',
      until: '',
      part: 'none',
      day: '',
      kind: 'work',
      weekdays: [],
      hours: 'none',
    };
    hubPlan.mockResolvedValueOnce({
      kind: 'schedule',
      days: [],
      free: [],
      items: [
        { ...read, title: 'sleep', guess: 480, at: '22:30', hours: 'sleep' },
        { ...read, title: 'Gym' },
        { ...read, title: 'Piano' },
      ],
    });
    const onScheduleSaved = vi.fn();
    show(
      <PlanDayPage
        words="a routine please: bed at 22:30, gym, piano"
        onWordsTaken={() => undefined}
        onDone={() => undefined}
        onScheduleSaved={onScheduleSaved}
      />,
    );
    const lines = within(await screen.findByRole('region', { name: 'The routines' }));
    lines.getByText('Every day · 22:30–06:30');
    lines.getByText(/Changes your routine Sleep. Now: Every day · 23:00–07:00/);
    fireEvent.click(lines.getByLabelText(/^Piano/));
    fireEvent.click(lines.getByRole('button', { name: 'Edit Gym' }));
    const form = within(lines.getByRole('form', { name: 'Edit Gym' }));
    fireEvent.change(form.getByLabelText('Name'), { target: { value: 'Swim' } });
    fireEvent.click(form.getByRole('button', { name: 'OK' }));

    // The other kind and back: nothing is lost or added twice.
    fireEvent.click(screen.getByRole('button', { name: 'Plan one day instead' }));
    expect(await screen.findAllByLabelText('Name of Gym')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Make a routine that repeats instead' }));
    const piano = (await screen.findByLabelText(/^Piano/)) as HTMLInputElement;
    expect(piano.checked).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onScheduleSaved).toHaveBeenCalled());
    const times = async () =>
      (await store.repos.routines.list(store.db)).map(
        (each) => `${each.title} ${each.windowStart}`,
      );
    expect(await times()).toEqual(['Sleep 22:30', 'Swim 06:30']);
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(async () => expect(await times()).toEqual(['Sleep 23:00']));
  });
});
