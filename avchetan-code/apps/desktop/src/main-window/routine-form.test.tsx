// @vitest-environment happy-dom
import { PLAN_BREAK_PREFERENCE, runWrite } from '@avchetan/core';
import { type ClientStore, routineHoldsTasks } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { writeContext } from '../services/actions';
import { ServicesProvider } from '../services-context';
import { PlanBreakSetting } from './plan-break-setting';
import { RoutineForm } from './routine-form';

let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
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
      <ServicesProvider services={services}>{ui}</ServicesProvider>
    </QueryClientProvider>,
  );
}

describe('Tasks can go here', () => {
  it('is offered once the routine has a time, and saved with it', async () => {
    const onDone = vi.fn();
    show(<RoutineForm routine={null} onDone={onDone} />);
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Office' } });
    expect(screen.queryByLabelText(/Tasks can go here/)).toBeNull();
    fireEvent.click(screen.getByLabelText('At a time'));
    fireEvent.click(screen.getByLabelText(/Tasks can go here/));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onDone).toHaveBeenCalled());
    const [office] = await store.repos.routines.list(store.db);
    expect(office && routineHoldsTasks(office)).toBe(true);
  });
});

describe('Breaks in a day plan', () => {
  it('shows 10 minutes and saves another length', async () => {
    show(<PlanBreakSetting />);
    const field = screen.getByLabelText('Breaks in a day plan') as HTMLSelectElement;
    await waitFor(() => expect(field.value).toBe('10'));
    fireEvent.change(field, { target: { value: '0' } });
    await waitFor(async () => expect(await PLAN_BREAK_PREFERENCE.load(store.db)).toBe(0));
  });
});
