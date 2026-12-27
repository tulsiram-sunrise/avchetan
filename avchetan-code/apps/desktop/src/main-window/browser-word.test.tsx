// @vitest-environment happy-dom
import { SITE_TIME_SETTING } from '@avchetan/core';
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { RuleSuggestions } from './screen-time-assign';

const TODAY = '2026-12-18';

async function renderSuggestions(site: string | null) {
  const { store } = await openTestStore();
  const project = await store.write(async (tx) => {
    const time = { loggedDate: TODAY, app: 'msedge.exe', activeSec: 3600 };
    const more = { appName: 'Edge', projectId: null, tagPaths: [], switchCount: 1 };
    await store.repos.screenTime.addTime(
      tx,
      [9, 10, 11].map((hour) => ({ ...time, ...more, hour, maxStreakSec: 60 })),
    );
    if (site) await SITE_TIME_SETTING.save(tx, [{ ...time, hour: 9, site }], store.clock.now());
    return store.repos.projects.create(tx, { name: 'Shop' });
  });
  const run = vi.fn(async () => undefined);
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    actions: { run },
  } as unknown as AppServices;
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ServicesProvider services={services}>
        <RuleSuggestions today={TODAY} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { run, project };
}

afterEach(cleanup);

describe('a browser suggestion', () => {
  it('links the site, or a narrower word, to a project', async () => {
    const { run, project } = await renderSuggestions('GitHub');
    fireEvent.click(await screen.findByRole('button', { name: 'Link GitHub to a project' }));

    const word = await screen.findByLabelText<HTMLInputElement>('Tab titles with');
    expect(word.value).toBe('GitHub');
    fireEvent.change(word, { target: { value: ' acme/shop ' } });
    fireEvent.change(screen.getByLabelText('count for'), { target: { value: project.id } });
    fireEvent.click(screen.getByRole('button', { name: 'Link' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith(
        'screen.linkBrowserWord',
        expect.objectContaining({ word: 'acme/shop', projectId: project.id, today: TODAY }),
      ),
    );
    expect((await screen.findByRole('status')).textContent).toBe(
      'From now on, windows with "acme/shop" in the title count for Shop.',
    );
  });

  it('asks for a word when it knows no site', async () => {
    await renderSuggestions(null);
    fireEvent.click(await screen.findByRole('button', { name: /^Choose a word for/ }));
    const word = await screen.findByLabelText<HTMLInputElement>('Tab titles with');
    expect(word.value).toBe('');
    const link = screen.getByRole<HTMLButtonElement>('button', { name: 'Link' });
    expect(link.disabled).toBe(true);
  });
});
