// @vitest-environment happy-dom
import { createUsageCounter } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import type { MainView } from '../native/events';
import { ServicesProvider } from '../services-context';
import { usePageCounts } from './use-page-counts';
import { WhatYouUse } from './what-you-use';

vi.mock('@tauri-apps/api/event', () => ({ emit: async () => {}, listen: async () => () => {} }));

// As the app's: today is the store's own day.
const DAY = '2026-10-26';
vi.mock('../queries/days', () => ({ useToday: () => DAY }));

function Page(props: { view: MainView; hidden: boolean }) {
  usePageCounts(props.view, props.hidden);
  return <WhatYouUse />;
}

let store: ClientStore;
let show: (view: MainView, hidden?: boolean) => void;
const totals = async () => Object.fromEntries(await store.usage.usageSince(store.db, DAY));

beforeEach(async () => {
  ({ store } = await openTestStore());
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    usage: createUsageCounter({ store, today: () => DAY, nowMs: () => 0 }),
  } as unknown as AppServices;
  const page = (view: MainView, hidden = false) => (
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <Page view={view} hidden={hidden} />
      </ServicesProvider>
    </QueryClientProvider>
  );
  const { rerender } = render(page('timeline', true));
  show = (view, hidden) => rerender(page(view, hidden));
});
afterEach(cleanup);

it('counts pages once shown, not while locked and not setup', async () => {
  show('setup');
  show('timeline');
  show('tags');
  await waitFor(async () => expect(await totals()).toEqual({ 'page:today': 1, 'page:tags': 1 }));
});

it('shows the counts, and clears them only after asking', async () => {
  show('tags');
  await waitFor(async () => expect(await totals()).toEqual({ 'page:tags': 1 }));
  fireEvent.click(screen.getByRole('button', { name: 'What you use' }));
  expect((await screen.findByText('Tags')).parentElement?.textContent).toBe('Tags1');
  fireEvent.click(screen.getByRole('button', { name: 'Clear the counts' }));
  expect(await totals()).toEqual({ 'page:tags': 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Clear the counts' }));
  await waitFor(async () => expect(await totals()).toEqual({}));
  await waitFor(() => expect(screen.queryByText('Tags')).toBeNull());
});

it('stops counting when switched off', async () => {
  fireEvent.click(screen.getByRole('button', { name: 'What you use' }));
  const box = (await screen.findByLabelText('Count what I use')) as HTMLInputElement;
  await waitFor(() => expect(box.disabled).toBe(false));
  fireEvent.click(box);
  await waitFor(() => expect(box.checked).toBe(false));
  show('people');
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(await totals()).toEqual({});
});
