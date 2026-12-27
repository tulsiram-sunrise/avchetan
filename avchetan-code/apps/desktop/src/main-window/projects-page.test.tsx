// @vitest-environment happy-dom
import { openTestStore } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { ProjectsPage } from './projects-page';
import { UNDO_MS, UndoProvider } from './undo-bar';

/** The page with an active project, *Garden*, and an archived one, *Shop*. */
async function renderPage() {
  const { store } = await openTestStore();
  const { projects } = store.repos;
  const [garden, shop] = await store.write(async (tx) => {
    const made = [
      await projects.create(tx, { name: 'Garden' }),
      await projects.create(tx, { name: 'Shop' }),
    ] as const;
    await projects.archive(tx, made[1].id);
    return made;
  });
  const run = vi.fn(async () => undefined);
  const services = { store, actions: { run } } as unknown as AppServices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <UndoProvider>
          <ProjectsPage onOpenTag={() => undefined} onOpenDay={() => undefined} />
        </UndoProvider>
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { run, garden, shop };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('ProjectsPage', () => {
  it('archives after the time to undo is up', async () => {
    const { run, garden } = await renderPage();
    const archive = await screen.findByRole('button', { name: 'Archive Garden' });
    vi.useFakeTimers();
    fireEvent.click(archive);

    expect(screen.queryByRole('button', { name: 'Garden' })).toBeNull();
    expect(screen.getByRole('status').textContent).toContain('Archived Garden');
    expect(run).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS));
    expect(run).toHaveBeenCalledWith('project.archive', { id: garden.id });
  });

  it('brings the project back with Undo, and writes nothing', async () => {
    const { run } = await renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Archive Garden' }));
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));

    expect(screen.getByRole('button', { name: 'Garden' })).toBeTruthy();
    expect(run).not.toHaveBeenCalled();
  });

  it('lists archived projects apart, each with Restore', async () => {
    const { run, shop } = await renderPage();
    await screen.findByText('Archived (1)');
    fireEvent.click(screen.getByRole('button', { name: 'Restore Shop' }));
    await waitFor(() => expect(run).toHaveBeenCalledWith('project.restore', { id: shop.id }));
  });
});
