// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DevicesList } from './devices-list';

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

const hub = vi.hoisted(() => ({ devices: [] as unknown[] }));
vi.mock('../queries/sync', () => ({
  useHubDevices: () => ({
    data: { devices: hub.devices, thisDevice: 'this-pc' },
    isPending: false,
    error: null,
  }),
  useRemoveHubDevice: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));
vi.mock('./frame/icon', () => ({ Icon: () => null }));
vi.mock('../queries/recovery-key', () => ({
  useMakeNewRecoveryKey: () => ({ mutate: vi.fn(), isPending: false, error: null }),
}));

const SILENT = /Hasn’t synced for 90 days/;

function show(device: { id?: string; lastSeenAt: string | null; createdAt: string }) {
  hub.devices = [{ id: 'phone', name: 'Old phone', platform: 'android', paired: true, ...device }];
  render(<DevicesList enabled />);
  fireEvent.click(screen.getByRole('button', { name: 'Show devices' }));
  return screen.queryByText(SILENT);
}

afterEach(cleanup);

describe('DevicesList', () => {
  it('says when a device hasn’t synced for 90 days', () => {
    expect(show({ createdAt: daysAgo(200), lastSeenAt: daysAgo(91) })).not.toBeNull();
  });

  it('counts from pairing for a device that never synced', () => {
    expect(show({ createdAt: daysAgo(91), lastSeenAt: null })).not.toBeNull();
  });

  it('says nothing before that, nor about this PC', () => {
    expect(show({ createdAt: daysAgo(200), lastSeenAt: daysAgo(89) })).toBeNull();
    cleanup();
    expect(show({ id: 'this-pc', createdAt: daysAgo(200), lastSeenAt: daysAgo(120) })).toBeNull();
  });
});
