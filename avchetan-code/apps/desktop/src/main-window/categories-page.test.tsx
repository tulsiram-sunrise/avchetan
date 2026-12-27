// @vitest-environment happy-dom
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { CategoriesPage } from './categories-page';
import { UNDO_MS, UndoProvider } from './undo-bar';

/** The page with a category of the user's, *Music*, and an archived one, *Garden*. */
async function renderPage() {
  const { store } = await openTestStore();
  const { categories } = store.repos;
  const [music, garden] = await store.write(async (tx) => {
    const made = [
      await categories.create(tx, { name: 'Music', origin: 'user' }),
      await categories.create(tx, { name: 'Garden', origin: 'user' }),
    ] as const;
    await categories.archive(tx, made[1].id);
    return made;
  });
  const run = vi.fn(async () => undefined);
  const services = { store, actions: { run } } as unknown as AppServices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <UndoProvider>
          <CategoriesPage />
        </UndoProvider>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { run, music, garden };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('CategoriesPage', () => {
  it('archives after the time to undo is up', async () => {
    const { run, music } = await renderPage();
    const archive = await screen.findByRole('button', { name: 'Archive Music' });
    vi.useFakeTimers();
    fireEvent.click(archive);

    expect(screen.queryByRole('button', { name: 'Archive Music' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Archived Music');
    expect(run).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS));
    expect(run).toHaveBeenCalledWith('category.archive', { id: music.id });
  });

  it('lists archived categories apart, each with Restore', async () => {
    const { run, garden } = await renderPage();
    await screen.findByText('Archived (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Restore Garden' }));
    await waitFor(() => expect(run).toHaveBeenCalledWith('category.restore', { id: garden.id }));
  });
});
