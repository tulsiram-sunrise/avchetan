// @vitest-environment happy-dom
import { AppError } from '@avchetan/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import type { HubStatus } from '../native/hub';
import { ServicesProvider } from '../services-context';
import { HubDataRow, HubLocked } from './hub-encryption';
import { HubImportChoice } from './hub-import';
import { HubOldData } from './hub-old-data';

const config = { enabled: true, port: 8787, extraction: null, analysis: null, embedding: null };
const statusWith = (data: HubStatus['data']): HubStatus => ({
  phase: 'running',
  config,
  dataFolder: '',
  hasData: true,
  restarts: 0,
  error: null,
  data,
  logs: [],
});

function show(children: ReactNode, hub: object = {}) {
  const services = { platform: { hub } } as unknown as AppServices;
  return render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ServicesProvider services={services}>{children}</ServicesProvider>
    </QueryClientProvider>,
  );
}

afterEach(cleanup);

describe('HubDataRow', () => {
  it('says nothing until the hub does, then whether its data is encrypted', () => {
    expect(show(<HubDataRow status={statusWith(null)} />).container.textContent).toBe('');
    cleanup();
    show(<HubDataRow status={statusWith({ kind: 'encrypted' })} />);
    expect(screen.getByText("Your hub's data on this PC is encrypted")).toBeTruthy();
    cleanup();
    show(<HubDataRow status={statusWith({ kind: 'needs_recovery_key' })} />);
    expect(screen.getByText(/needs your recovery key first/)).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('restarts the hub to encrypt now, and names the space it lacks', async () => {
    const configure = vi.fn(async () => statusWith({ kind: 'encrypting' }));
    show(<HubDataRow status={statusWith({ kind: 'ready' })} />, { configure });
    fireEvent.click(screen.getByRole('button', { name: 'Encrypt now' }));
    await waitFor(() => expect(configure).toHaveBeenCalledWith(config));
    cleanup();
    const failed = { kind: 'failed', code: 'hub_encrypt_no_space', neededMb: 512 } as const;
    show(<HubDataRow status={statusWith(failed)} />, { configure });
    expect(screen.getByText(/needs 512 MB of free space/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Help' })).toBeTruthy();
  });
});

describe('HubLocked', () => {
  it('opens the data with the typed key, or says the key is the wrong one', async () => {
    const wrong = new AppError('recovery_key_wrong', 'That recovery key doesn’t open it');
    const unlock = vi
      .fn()
      .mockRejectedValueOnce(wrong)
      .mockResolvedValue(statusWith({ kind: 'encrypted' }));
    const onChanged = vi.fn();
    show(<HubLocked onChanged={onChanged} />, { unlock });
    const button = screen.getByRole<HTMLButtonElement>('button', { name: /Open the hub/ });
    expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'a made-up key' } });
    fireEvent.click(button);
    expect((await screen.findByRole('alert')).textContent).toMatch(/doesn’t open it/);
    fireEvent.click(button);
    await waitFor(() => expect(onChanged).toHaveBeenCalledOnce());
    expect(unlock).toHaveBeenCalledWith('a made-up key');
  });
});

describe('HubImportChoice', () => {
  it('asks for the recovery key only when the folder needs one', () => {
    const chosen = { folder: 'D:\\old\\pglite-data', recoveryKey: '' };
    const onChange = vi.fn();
    show(<HubImportChoice chosen={chosen} onChange={onChange} needsKey={false} />);
    expect(screen.queryByLabelText('Recovery key')).toBeNull();
    cleanup();
    show(<HubImportChoice chosen={chosen} onChange={onChange} needsKey />);
    fireEvent.change(screen.getByLabelText('Recovery key'), { target: { value: 'a key' } });
    expect(onChange).toHaveBeenCalledWith({ ...chosen, recoveryKey: 'a key' });
  });
});

describe('HubOldData', () => {
  it('deletes kept data only after asking', async () => {
    const old = {
      name: 'pglite-data-before-restore-1790000000',
      movedAt: '2026-09-21T14:13:20.000Z',
      sizeBytes: 2_097_152,
      encrypted: false,
    };
    const listOldData = vi.fn().mockResolvedValueOnce([old]).mockResolvedValue([]);
    const deleteOldData = vi.fn(async () => null);
    show(<HubOldData />, { listOldData, deleteOldData });
    expect(await screen.findByText(/2\.0 MB, not encrypted/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Delete the hub data kept/ }));
    expect(deleteOldData).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Delete for good' }));
    await waitFor(() => expect(deleteOldData).toHaveBeenCalledWith(old.name));
    await waitFor(() => expect(screen.queryByText(/2\.0 MB/)).toBeNull());
  });
});
