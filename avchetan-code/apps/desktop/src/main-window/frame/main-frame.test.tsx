// @vitest-environment happy-dom
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore, writeRawSetting } from '@avchetan/db/testing';
import type { LayoutId } from '@avchetan/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../../app-services';
import type { MainView } from '../../native/events';
import { ServicesProvider } from '../../services-context';
import { MainFrame } from './main-frame';
import { NAV_ITEMS } from './navigation';

vi.mock('@tauri-apps/api/event', () => ({ emit: async () => {}, listen: async () => () => {} }));

const LAYOUTS: LayoutId[] = ['flat-sidebar', 'grouped-sidebar', 'icon-rail', 'top-tabs'];
const MENU = ['Today', 'Plan', 'Insights', 'Library'];

let store: ClientStore;
beforeEach(async () => {
  localStorage.clear();
  ({ store } = await openTestStore());
});
afterEach(cleanup);

function Window({ start }: { start: MainView }) {
  const [view, setView] = useState(start);
  return (
    <MainFrame view={view} onOpen={setView} onPalette={() => {}} onKeys={() => {}}>
      <p>page:{view}</p>
    </MainFrame>
  );
}

/** Waits for the layout, which is read from the settings: each draws a different menu. */
async function open(layout: LayoutId, start: MainView = 'timeline') {
  await writeRawSetting(store, 'appearance.layout', layout);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={{ store } as unknown as AppServices}>
        <Window start={start} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  await vi.waitFor(() => {
    const read = client
      .getQueryCache()
      .getAll()
      .map((query) => query.state.data);
    expect(read).toContainEqual(expect.objectContaining({ layout }));
  });
  await act(async () => {});
}

const menu = () => within(screen.getByRole('navigation', { name: 'Sections' }));
const click = (name: string) => fireEvent.click(menu().getByRole('button', { name }));
const tabs = (group: string) => screen.queryByRole('navigation', { name: `${group} pages` });
const tabNames = (group: string) =>
  within(tabs(group) as HTMLElement)
    .getAllByRole('button')
    .map((button) => button.textContent);
const shown = () => screen.getByText(/^page:/).textContent;

describe.each(LAYOUTS)('the %s menu', (layout) => {
  it('has the same items, and each item’s pages as tabs', async () => {
    await open(layout);
    for (const name of MENU) expect(menu().getByRole('button', { name })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeTruthy();
    expect(tabs('Plan')).toBeNull();
    click('Plan');
    expect(shown()).toBe('page:tasks');
    expect(tabNames('Plan')).toEqual(['Tasks', 'Routines']);
    click('Library');
    expect(shown()).toBe('page:people');
    expect(tabNames('Library')).toEqual(['People', 'Projects', 'Tags', 'Categories']);
  });

  it('opens an item on the tab last used in it', async () => {
    await open(layout);
    click('Library');
    fireEvent.click(within(tabs('Library') as HTMLElement).getByText('Tags'));
    click('Today');
    click('Library');
    expect(shown()).toBe('page:tags');
  });

  it('opens Plan my day from Plan, which stays the open item', async () => {
    await open(layout, 'routines');
    fireEvent.click(screen.getByRole('button', { name: 'Plan my day' }));
    expect(shown()).toBe('page:plan-day');
    const plan = menu().getByRole('button', { name: 'Plan' });
    expect(plan.getAttribute('aria-current')).toBe('page');
    click('Plan');
    expect(shown()).toBe('page:routines');
  });
});

it('lists the open item’s pages in the grouped sidebar, and only there', async () => {
  await open('grouped-sidebar', 'trends');
  expect(menu().getByRole('button', { name: 'Screen time' })).toBeTruthy();
  expect(menu().queryByRole('button', { name: 'Tags' })).toBeNull();
  cleanup();
  await open('flat-sidebar', 'trends');
  expect(menu().queryByRole('button', { name: 'Screen time' })).toBeNull();
});

it('reaches every page of v0.12’s menu', () => {
  const before =
    'timeline tasks routines people review trends screen-time projects tags categories';
  const views = NAV_ITEMS.map((item) => item.view);
  for (const view of `${before} settings`.split(' ')) expect(views).toContain(view);
});
