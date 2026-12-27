import { type CollectorConfig, type CollectorPort, takenSessionsSchema } from '@avchetan/core';
import { z } from 'zod';
import { callNative, type Invoke } from './ipc';

const statusSchema = z.object({ counting: z.boolean(), held: z.int().nonnegative() });

/** Screen time's collector (src-tauri/src/screen_time/): sessions in memory only. */
export function createScreenTime(invoke: Invoke) {
  return {
    configure: (config: CollectorConfig) =>
      callNative(invoke, 'screen_configure', { config }, z.null()).then(() => undefined),
    take: () => callNative(invoke, 'screen_take_sessions', {}, takenSessionsSchema),
    ack: (upTo: number) =>
      callNative(invoke, 'screen_ack_sessions', { upTo }, z.null()).then(() => undefined),
    forget: (sinceMs: number) =>
      callNative(invoke, 'screen_forget', { sinceMs }, z.null()).then(() => undefined),
    icons: (apps: readonly string[]) =>
      callNative(invoke, 'screen_app_icons', { apps }, z.record(z.string(), z.string())),
    status: () => callNative(invoke, 'screen_status', {}, statusSchema),
  } satisfies CollectorPort & Record<string, unknown>;
}

export type ScreenTime = ReturnType<typeof createScreenTime>;
