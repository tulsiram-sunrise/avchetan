import { LLM_PROVIDERS } from '@avchetan/core';
import { z } from 'zod';
import { callNative, type Invoke } from './ipc';

const modelSlotSchema = z.object({ provider: z.enum(LLM_PROVIDERS), model: z.string().min(1) });

export const hubConfigSchema = z.object({
  enabled: z.boolean(),
  port: z.number().int().min(1024).max(65_535),
  extraction: modelSlotSchema.nullable(),
  analysis: modelSlotSchema.nullable(),
  embedding: modelSlotSchema.nullable(),
});
export type HubConfig = z.infer<typeof hubConfigSchema>;

const hubStatusSchema = z.object({
  phase: z.enum(['off', 'starting', 'running', 'restarting', 'failed']),
  config: hubConfigSchema,
  dataFolder: z.string(),
  /** The data folder already holds a hub's database. */
  hasData: z.boolean(),
  restarts: z.number().int().nonnegative(),
  /** Why it stopped trying, as an error code (docs/user-guide/troubleshooting.md). */
  error: z.string().nullable(),
  /** How its data is kept, once the running hub has said so (ADR-0045). */
  data: z
    .discriminatedUnion('kind', [
      z.object({ kind: z.enum(['encrypting', 'encrypted', 'needs_recovery_key', 'ready']) }),
      z.object({
        kind: z.literal('failed'),
        code: z.string(),
        neededMb: z.number().int().positive().nullable(),
      }),
    ])
    .nullable(),
  logs: z.array(z.string()),
});
export type HubStatus = z.infer<typeof hubStatusSchema>;

const hubBackupsSchema = z.array(
  z.object({ name: z.string(), sizeBytes: z.number().int().nonnegative() }),
);

const oldHubDataSchema = z.object({
  name: z.string(),
  /** Rust gives milliseconds; the screens show an instant. */
  movedAt: z
    .number()
    .int()
    .nonnegative()
    .transform((ms) => new Date(ms).toISOString()),
  sizeBytes: z.number().int().nonnegative(),
  encrypted: z.boolean(),
});
export type OldHubData = z.infer<typeof oldHubDataSchema>;

/** The built-in Home Hub process (src-tauri/src/commands/hub/, ADR-0024). */
export function createHub(invoke: Invoke) {
  return {
    status: () => callNative(invoke, 'hub_status', {}, hubStatusSchema),
    /** Saves the hub's settings and starts, restarts or stops it to match. */
    configure: (config: HubConfig) =>
      callNative(invoke, 'hub_configure', { config }, hubStatusSchema),
    /**
     * Copies another hub's `pglite-data` folder in. Only while the hub is off and empty. An
     * encrypted one that this PC's recovery keys don't open needs the key it was used with.
     */
    importData: (source: string, recoveryKey: string | null) =>
      callNative(invoke, 'hub_import_data', { source, recoveryKey }, hubStatusSchema),
    /** The hub's data is locked: the recovery key opens it, and the hub starts again. */
    unlock: (recoveryKey: string) =>
      callNative(invoke, 'hub_unlock', { recoveryKey }, hubStatusSchema),
    /** What earlier restores moved aside, newest first. */
    listOldData: () => callNative(invoke, 'hub_old_data_list', {}, z.array(oldHubDataSchema)),
    deleteOldData: (name: string) => callNative(invoke, 'hub_old_data_delete', { name }, z.null()),
    /** The hub's daily snapshots, newest first. */
    listBackups: () => callNative(invoke, 'hub_backup_list', {}, hubBackupsSchema),
    /** Puts a snapshot back, keeping the current data beside it, and starts the hub again. */
    restore: (name: string) => callNative(invoke, 'hub_restore', { name }, hubStatusSchema),
    /** The first port from `from` up that nothing listens on. */
    freePort: (from: number) => callNative(invoke, 'hub_free_port', { from }, z.number().int()),
    openFolder: (folder: 'data' | 'backups') =>
      callNative(invoke, 'hub_folder_open', { folder }, z.null()),
  };
}

export type Hub = ReturnType<typeof createHub>;
