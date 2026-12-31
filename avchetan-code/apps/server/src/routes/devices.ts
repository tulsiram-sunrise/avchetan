import { devices } from '@avchetan/db/pg';
import { registerDeviceRequestSchema, removeDeviceRequestSchema } from '@avchetan/sync/protocol';
import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import type { AppDeps, AppEnv } from '../app';
import { removeDevice } from '../device-keys';
import { readBody } from './read-body';

/**
 * `POST /v2/devices/register`: a paired device tells the hub its name, mode and brief settings
 * when they change. Only pairing adds a device (pairing.ts), and the platform stays the one it
 * paired with: a phone can't make itself a PC, which may make pairing codes.
 *
 * `POST /v2/devices/remove`: a paired PC removes another device (security spec §5).
 */
export function deviceRoutes({ db, clock, onAccessChanged }: AppDeps) {
  return new Hono<AppEnv>()
    .post('/devices/remove', async (c) => {
      const { deviceId } = readBody(c, removeDeviceRequestSchema);
      await removeDevice({ db, clock }, c.get('deviceId'), deviceId);
      await onAccessChanged?.();
      return c.json({ deviceId });
    })
    .post('/devices/register', async (c) => {
      const { name, extractionMode, timeZone, briefTime } = readBody(
        c,
        registerDeviceRequestSchema,
      );
      const deviceId = c.get('deviceId');
      const now = clock.now();
      // Older apps send neither; keep what an earlier registration said.
      const brief = {
        ...(timeZone !== undefined ? { timeZone } : {}),
        ...(briefTime !== undefined ? { briefTime } : {}),
      };
      await db
        .update(devices)
        .set({ name, extractionMode, ...brief, lastSeenAt: now })
        .where(eq(devices.id, deviceId));
      return c.json({ deviceId, serverTime: now });
    });
}
