// @vitest-environment happy-dom
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { OnScreen } from './brief-on-screen';

const DAY = '2026-12-28';

function renderPart(store: ClientStore, text: string | null) {
  const run = vi.fn(async () => undefined);
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    actions: { run },
  } as unknown as AppServices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <OnScreen day={DAY} text={text} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return run;
}

afterEach(cleanup);

describe('On screen in the brief', () => {
  it('lists a project’s unlogged time, without a saved line too, and logs a block', async () => {
    const { store } = await openTestStore();
    const block = await store.write(async (tx) => {
      const { id: projectId } = await store.repos.projects.create(tx, { name: 'Engineering' });
      await store.repos.screenTime.addTime(tx, [
        {
          loggedDate: DAY,
          hour: 10,
          app: 'Code.exe',
          appName: 'Visual Studio Code',
          projectId,
          tagPaths: [],
          activeSec: 3000,
          switchCount: 1,
          maxStreakSec: 600,
        },
      ]);
      return store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: DAY,
        startedAt: `${DAY}T10:05:00.000Z`,
        endedAt: `${DAY}T10:55:00.000Z`,
        activeSec: 3000,
        projectId,
        app: null,
      });
    });
    const run = renderPart(store, null);
    expect(await screen.findByText('Engineering: 50 min on screen, no time logged')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Log Engineering, 10:05–10:55, as an activity' }),
    );
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('screen.logFocusBlock', { id: block.id, timeZone: 'UTC' }),
    );
  });

  it('shows the saved line alone when everything is logged', async () => {
    const { store } = await openTestStore();
    renderPart(store, '1 h 40 min');
    expect(await screen.findByText('1 h 40 min')).toBeTruthy();
    expect(screen.queryByRole('list')).toBeNull();
  });
});
