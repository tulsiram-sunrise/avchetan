// @vitest-environment happy-dom
import { onlineManager } from '@tanstack/react-query';
import { afterEach, expect, it, vi } from 'vitest';
import { createQueryClient } from './query-client';

afterEach(() => onlineManager.setOnline(true));

it('saves and reads at once while Windows says there is no network', async () => {
  const client = createQueryClient();
  client.mount();
  window.dispatchEvent(new Event('offline'));
  expect(onlineManager.isOnline()).toBe(false);

  const save = vi.fn(async () => 'saved');
  const read = vi.fn(async () => 'read');
  void client.getMutationCache().build(client, { mutationFn: save }).execute(undefined);
  void client.fetchQuery({ queryKey: ['logs'], queryFn: read });
  await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
  await vi.waitFor(() => expect(read).toHaveBeenCalledOnce());
  client.unmount();
});
