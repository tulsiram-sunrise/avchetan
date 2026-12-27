import { z } from 'zod';
import { callNative, type Invoke } from './ipc';

const statusSchema = z.object({
  /** `none`: this PC has no Bluetooth that can broadcast. */
  bluetooth: z.enum(['ready', 'off', 'none']),
  /** How long the PC is still shown to phones; 0 when it isn't. */
  secondsLeft: z.int().nonnegative(),
});
export type NearbyStatus = z.infer<typeof statusSchema>;

/** Showing this PC to phones over Bluetooth (src-tauri/src/nearby.rs): 5 minutes at a time. */
export function createNearby(invoke: Invoke) {
  return {
    status: () => callNative(invoke, 'nearby_status', {}, statusSchema),
    show: (payloads: readonly Uint8Array[]) =>
      callNative(
        invoke,
        'nearby_show',
        { payloads: payloads.map((payload) => [...payload]) },
        z.null(),
      ).then(() => undefined),
    stop: () => callNative(invoke, 'nearby_stop', {}, z.null()).then(() => undefined),
  };
}

export type Nearby = ReturnType<typeof createNearby>;
