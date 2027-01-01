// @vitest-environment happy-dom
import { saveRingSetting } from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { PlanLine, PlanNotify } from './plan-notify';

const DAY = '2026-10-27';

afterEach(cleanup);

async function renderPlan(ring: boolean, today = DAY) {
  const { store } = await openTestStore({ newId: () => crypto.randomUUID() });
  if (ring) await saveRingSetting(store, true);
  await store.write(async (tx) => {
    const walk = {
      taskId: null,
      title: 'Walk',
      kind: 'break' as const,
      startMin: 600,
      lengthMin: 30,
      fixed: false,
      lengthSource: 'given' as const,
      part: null,
    };
    await store.repos.dayPlans.save(tx, { planDate: DAY, freeHours: [], items: [walk] });
    await store.repos.dayPlans.setNotify(tx, DAY, true);
  });
  const plan = await store.repos.dayPlans.on(store.db, DAY);
  if (!plan) throw new Error('no plan');
  const run = vi.fn(async () => undefined);
  const services = { store, actions: { run } } as unknown as AppServices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <PlanNotify plan={plan} day={DAY} today={today} />
        <PlanLine day={DAY} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await screen.findByText('Your plan: 0 of 1 done.');
  return run;
}

it('says when this PC stays quiet, and turns the notifications off', async () => {
  const run = await renderPlan(false);
  await screen.findByText(/This PC stays quiet/);
  fireEvent.click(screen.getByLabelText('Notify me at each start'));
  await waitFor(() =>
    expect(run).toHaveBeenCalledWith('plan.setNotify', { planDate: DAY, notify: false }),
  );
});

it('says nothing more on a PC that rings, and isn’t there for a day gone by', async () => {
  await renderPlan(true);
  expect(screen.queryByText(/This PC stays quiet/)).toBeNull();
  cleanup();
  await renderPlan(true, '2026-10-28');
  expect(screen.queryByLabelText('Notify me at each start')).toBeNull();
});
