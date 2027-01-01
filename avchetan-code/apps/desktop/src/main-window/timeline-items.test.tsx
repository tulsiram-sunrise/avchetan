// @vitest-environment happy-dom
import type { Activity, RawLog } from '@avchetan/db/sqlite';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ActivityRow, EntryActions } from './timeline-items';
import { UNDO_MS, UndoProvider } from './undo-bar';

const run = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('./frame/icon', () => ({ Icon: () => null }));
vi.mock('../services-context', () => ({ useServices: () => ({ actions: { run } }) }));
vi.mock('../queries/organize', () => ({
  useAction: () => ({ mutate: vi.fn(), isPending: false, error: null }),
  useActiveCategories: () => ({ data: [{ id: 'food', name: 'Food' }] }),
  useCategoryNames: () => ({ data: new Map() }),
}));

const activity = { id: 'a1', title: 'Lunch', categoryId: 'food', metrics: {} } as Activity;
const entry = { id: 'e1', content: 'Lunch', privacy: 'normal', context: {} } as RawLog;

beforeEach(() => {
  vi.useFakeTimers();
  run.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('deleting on the timeline', () => {
  it.each([
    [
      'an activity',
      <ActivityRow key="a" activity={activity} />,
      'Delete Lunch',
      'activity.delete',
      'a1',
    ],
    ['an entry', <EntryActions key="e" rawLog={entry} />, 'Delete entry', 'log.delete', 'e1'],
  ])('deletes %s only after the time to undo', async (_, row, button, action, id) => {
    render(<UndoProvider>{row}</UndoProvider>);
    press(button);
    expect(run).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS));
    expect(run).toHaveBeenCalledExactlyOnceWith(action, { id });
  });

  it('keeps it after Undo', async () => {
    render(
      <UndoProvider>
        <ActivityRow activity={activity} />
      </UndoProvider>,
    );
    press('Delete Lunch');
    expect(screen.queryByText('Lunch')).toBeNull();
    press('Undo');
    await act(() => vi.advanceTimersByTimeAsync(UNDO_MS));
    expect(run).not.toHaveBeenCalled();
    expect(screen.getByText('Lunch')).toBeTruthy();
  });
});
