import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { addressGroup, socketAddress } from './socket-address';

const app = new Hono().get('/', (c) => c.json({ address: socketAddress(c) ?? null }));

async function addressFor(env?: unknown) {
  const response = await app.request('/', {}, env);
  expect(response.status).toBe(200);
  return ((await response.json()) as { address: string | null }).address;
}

describe('socketAddress', () => {
  it('is empty for an in-process request, which has no socket', async () => {
    expect(await addressFor()).toBeNull();
  });

  it("reads Node's socket", async () => {
    const incoming = { socket: { remoteAddress: '192.168.1.40', remotePort: 5000 } };
    expect(await addressFor({ incoming })).toBe('192.168.1.40');
  });
});

describe('addressGroup', () => {
  it('counts IPv4 as it is and IPv6 by its /64', () => {
    expect(addressGroup('192.0.2.7')).toBe('192.0.2.7');
    expect(addressGroup('::ffff:192.0.2.7')).toBe('192.0.2.7');
    expect(addressGroup('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(addressGroup('2001:0db8:0001:0002::1')).toBe('2001:db8:1:2::/64');
    expect(addressGroup('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(addressGroup('::1')).toBe('0:0:0:0::/64');
    expect(addressGroup('unknown')).toBe('unknown');
  });
});
