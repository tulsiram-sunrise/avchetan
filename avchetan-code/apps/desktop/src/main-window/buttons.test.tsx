// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AskFirst, MergeSelect } from './buttons';

vi.mock('./frame/icon', () => ({ Icon: () => null }));

afterEach(cleanup);
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('MergeSelect', () => {
  it('asks before merging, and does nothing on Cancel', () => {
    const onMerge = vi.fn();
    render(<MergeSelect name="#run" options={[{ id: '1', label: 'running' }]} onMerge={onMerge} />);
    const pick = () => fireEvent.change(screen.getByRole('combobox'), { target: { value: '1' } });

    pick();
    expect(onMerge).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog').textContent).toContain('Merge #run into running?');
    press('Cancel');
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(onMerge).not.toHaveBeenCalled();

    pick();
    press('Merge');
    expect(onMerge).toHaveBeenCalledExactlyOnceWith('1');
  });
});

describe('AskFirst', () => {
  it('runs only after the question, with the focus on Cancel', () => {
    const onConfirm = vi.fn();
    render(
      <AskFirst button="Disconnect…" question="Sure?" action="Disconnect" onConfirm={onConfirm} />,
    );
    press('Disconnect…');
    expect(onConfirm).not.toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe('Cancel');
    press('Disconnect');
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
