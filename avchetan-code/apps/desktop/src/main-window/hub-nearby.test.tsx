// @vitest-environment happy-dom
import { openTestStore } from '@avchetan/db/testing';
import { MemorySecretStore } from '@avchetan/shared/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import type { NearbyStatus } from '../native/nearby';
import { loadNearby, saveNearby } from '../services/nearby';
import { ServicesProvider } from '../services-context';
import { HubNearby } from './hub-nearby';

async function renderNearby(status: NearbyStatus, on = false) {
  const { store } = await openTestStore();
  const nearby = { status: async () => status, show: vi.fn(), stop: vi.fn(async () => undefined) };
  await saveNearby({ store, nearby }, on);
  const services = {
    store,
    platform: { nearby, hub: {}, secrets: new MemorySecretStore(), fetch: vi.fn() },
  } as unknown as AppServices;
  const { container } = render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <ServicesProvider services={services}>
        <HubNearby running />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return { store, container };
}

const button = () => screen.findByRole<HTMLButtonElement>('button', { name: /Show this PC/ });

afterEach(cleanup);

describe('HubNearby', () => {
  it('isn’t shown on a PC that can’t broadcast', async () => {
    const { container } = await renderNearby({ bluetooth: 'none', secondsLeft: 0 }, true);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container.textContent).toBe('');
  });

  it('starts off, and shows the PC as soon as it is turned on', async () => {
    const { store } = await renderNearby({ bluetooth: 'ready', secondsLeft: 0 });
    const box = await screen.findByLabelText<HTMLInputElement>(/Let my phone find this PC/);
    await waitFor(() => expect(box.disabled).toBe(false));
    expect(screen.queryByRole('button')).toBeNull();

    fireEvent.click(box);
    await waitFor(async () => expect(await loadNearby(store)).toBe(true));
    // This PC has no hub here: it tried at once and says why not.
    expect((await button()).disabled).toBe(false);
    expect(await screen.findByText(/Set up Sync on this device first/)).toBeTruthy();
  });

  it('says for how long, or that Bluetooth is off', async () => {
    await renderNearby({ bluetooth: 'ready', secondsLeft: 200 }, true);
    expect(await screen.findByText('Your phone can find this PC for 4 minutes.')).toBeTruthy();
    cleanup();
    await renderNearby({ bluetooth: 'off', secondsLeft: 0 }, true);
    expect((await button()).disabled).toBe(true);
    expect(screen.getByText(/Bluetooth is off on this PC/)).toBeTruthy();
  });
});
