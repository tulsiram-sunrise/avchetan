// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { type AskState, useDockStore } from '../stores/dock-store';
import { AskPanel } from './ask-panel';

function renderAnswer(answer: string) {
  const ask: AskState = {
    question: 'when did my knee hurt?',
    answer,
    sources: [],
    status: 'done',
    error: null,
  };
  useDockStore.setState({ ask });
  render(
    <ServicesProvider services={{} as AppServices}>
      <AskPanel />
    </ServicesProvider>,
  );
}

afterEach(() => {
  cleanup();
  useDockStore.setState({ ask: null });
});

describe('AskPanel', () => {
  it('shows "You wrote" and "It looks like" as two headings (v0.7.0 Day 4)', () => {
    renderAnswer(
      'You wrote:\nYour knee hurt after a run [1].\nIt looks like:\nLong runs strain it.',
    );

    expect(screen.getAllByRole('heading').map((heading) => heading.textContent)).toEqual([
      'You wrote',
      'It looks like',
    ]);
    expect(screen.getByText('Your knee hurt after a run [1].')).toBeTruthy();
    expect(screen.getByText('Long runs strain it.')).toBeTruthy();
  });

  it('shows an answer without labels as it came, with no headings', () => {
    renderAnswer('You did 3 workouts this week [1] [2] [3].');

    expect(screen.queryAllByRole('heading')).toEqual([]);
    expect(screen.getByText('You did 3 workouts this week [1] [2] [3].')).toBeTruthy();
  });
});
