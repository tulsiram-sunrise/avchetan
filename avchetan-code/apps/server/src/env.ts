import { isAbsolute, relative, resolve } from 'node:path';
import { LLM_PROVIDERS } from '@avchetan/core';
import { type LogLevel, ValidationError } from '@avchetan/shared';
import { SERVER_PROFILES } from '@avchetan/sync/protocol';
import { z } from 'zod';

const LOG_LEVELS = ['debug', 'info', 'warn', 'error'] as const satisfies readonly LogLevel[];

const flag = z
  .enum(['true', 'false'])
  .default('true')
  .transform((value) => value === 'true');

/** Whether `path` is `folder` or inside it. */
function isInside(path: string, folder: string): boolean {
  const between = relative(resolve(folder), resolve(path));
  return between === '' || (!between.startsWith('..') && !isAbsolute(between));
}

/** What must stay out of the hub's data folder, and why. A setting that isn't used is left out. */
const OUTSIDE_DATA_DIR = {
  SERVER_DEVICE_FILE: 'which a restore needs empty',
  HUB_DATA_KEY_FILE: 'a copy of that folder must not hold its key',
  HUB_SECRET_KEY_FILE: 'encrypting the hub’s data clears that folder',
  SYNC_TOKEN_FILE: 'encrypting the hub’s data clears that folder',
  BACKUP_DIR: 'encrypting the hub’s data clears that folder',
} as const;

function checkOutsideDataDir(
  env: {
    [name in keyof typeof OUTSIDE_DATA_DIR | 'HUB_SECRET_KEY' | 'SYNC_TOKEN']?: string | undefined;
  } & { DB_DRIVER: DatabaseConfig['driver']; PGLITE_DATA_DIR: string },
  ctx: z.RefinementCtx,
): void {
  if (env.DB_DRIVER !== 'pglite') return;
  const used = {
    ...env,
    ...(env.HUB_SECRET_KEY ? { HUB_SECRET_KEY_FILE: undefined } : {}),
    ...(env.SYNC_TOKEN ? { SYNC_TOKEN_FILE: undefined } : {}),
  };
  for (const name of Object.keys(OUTSIDE_DATA_DIR) as (keyof typeof OUTSIDE_DATA_DIR)[]) {
    const path = used[name];
    if (!path || !isInside(path, env.PGLITE_DATA_DIR)) continue;
    ctx.addIssue({
      code: 'custom',
      path: [name],
      message: `${name} must be outside PGLITE_DATA_DIR: ${OUTSIDE_DATA_DIR[name]}`,
    });
  }
}

/** Which database the server opens: PGlite's folder, or Postgres at its address. */
export type DatabaseConfig =
  | { driver: 'pglite'; dataDir: string }
  | { driver: 'postgres'; url: string };

function databaseOf(env: {
  DB_DRIVER: DatabaseConfig['driver'];
  DATABASE_URL?: string | undefined;
  PGLITE_DATA_DIR: string;
}): DatabaseConfig | null {
  if (env.DB_DRIVER === 'pglite') return { driver: 'pglite', dataDir: env.PGLITE_DATA_DIR };
  return env.DATABASE_URL ? { driver: 'postgres', url: env.DATABASE_URL } : null;
}

const envSchema = z
  .object({
    DB_DRIVER: z.enum(['postgres', 'pglite']).default('postgres'),
    DATABASE_URL: z.string().min(1).optional(),
    PGLITE_DATA_DIR: z.string().min(1).default('./pglite-data'),
    /**
     * Daily encrypted backups, the newest 7 kept, outside the data folder: a PGlite snapshot
     * (on by default) or a `pg_dump` on Postgres (off by default: Render's disk doesn't last;
     * deploy/cloud/compose.yml turns it on).
     */
    BACKUPS_ENABLED: z.enum(['true', 'false']).optional(),
    BACKUP_DIR: z.string().min(1).default('./pglite-backups'),
    /**
     * Where the server's own device keeps its copy of the entries (v0.7.0, ADR-0021), so a
     * restart picks up where it stopped. Unset: in memory, pulled again at every start (hosts
     * whose disk doesn't last). When the hub's data is encrypted, the copy is saved encrypted
     * beside this name instead (ADR-0045). Never inside PGLITE_DATA_DIR, which a restore needs empty.
     */
    SERVER_DEVICE_FILE: z.string().min(1).optional(),
    SERVER_PROFILE: z.enum(SERVER_PROFILES).default('cloud'),
    SYNC_TOKEN: z.string().min(32).optional(),
    /** Where a token the server makes itself (no SYNC_TOKEN) is saved, readable by its owner only. */
    SYNC_TOKEN_FILE: z.string().min(1).default('./sync-token.txt'),
    /**
     * The hub's X25519 secret key, 32 bytes base64url (ADR-0035; the desktop hub passes it), or
     * a long random value a host made (Render's Generate), which the key is derived from. Checked
     * by `loadHubKey`.
     */
    HUB_SECRET_KEY: z
      .string()
      .trim()
      .min(32, 'Expected a key, or at least 32 random characters')
      .optional(),
    /** Without HUB_SECRET_KEY, the key is kept here (made on the first start), owner-only. */
    HUB_SECRET_KEY_FILE: z.string().min(1).default('./hub-secret-key.txt'),
    /**
     * The key of the hub's encrypted files (ADR-0045): 64 bytes base64url from the desktop app, or
     * a long random value a host made. With neither setting the hub's folder stays readable.
     */
    HUB_DATA_KEY: z
      .string()
      .trim()
      .min(32, 'Expected a key, or at least 32 random characters')
      .optional(),
    /** Without HUB_DATA_KEY, the key is kept here, owner-only. Never inside PGLITE_DATA_DIR. */
    HUB_DATA_KEY_FILE: z.string().min(1).optional(),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8787),
    BIND_HOST: z.string().min(1).default('0.0.0.0'),
    LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
    /** Comma-separated addresses for the pairing QR code, when the server can't see its own. */
    PAIRING_URLS: z
      .string()
      .transform((value) =>
        value
          .split(',')
          .map((url) => url.trim())
          .filter(Boolean),
      )
      .pipe(z.array(z.url()))
      .optional(),
    /** Stop cleanly when stdin closes: how the desktop app stops the hub it runs (ADR-0024). */
    SHUTDOWN_ON_STDIN_CLOSE: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    /** A hub snapshot to put into PGLITE_DATA_DIR, which must be empty; then the server exits. */
    RESTORE_SNAPSHOT: z.string().min(1).optional(),
    /**
     * The recovery keys that open an encrypted RESTORE_SNAPSHOT, or the hub's encrypted folder
     * when its own key is lost, one per line. The desktop app
     * passes them to the restoring process only; the hub never keeps them.
     */
    RESTORE_RECOVERY_KEYS: z.string().min(1).optional(),
    /** Set after data was moved in from elsewhere, so devices sync everything again. */
    RESET_DATA_EPOCH: z
      .enum(['true', 'false'])
      .default('false')
      .transform((value) => value === 'true'),
    // The server organizes entries other devices left waiting (extraction-pipeline §5).
    FALLBACK_EXTRACTION_ENABLED: flag,
    FALLBACK_GRACE_MINUTES: z.coerce.number().int().min(0).default(15),
    /** The user's corrections go into the prompt as examples (product/correction-feedback.md). */
    EXTRACTION_LEARN_FROM_CORRECTIONS: flag,
    /** Minutes after the brief time before the server makes a daily brief no device made. */
    BRIEF_GRACE_MINUTES: z.coerce.number().int().min(0).max(180).default(30),
    /** With no provider, the server organizes nothing and devices do it themselves. */
    EXTRACTION_PROVIDER: z.enum(LLM_PROVIDERS).optional(),
    EXTRACTION_MODEL: z.string().min(1).optional(),
    /** The hub answers Ask questions for devices set to use it (ADR-0022). */
    ANALYSIS_PROVIDER: z.enum(LLM_PROVIDERS).optional(),
    ANALYSIS_MODEL: z.string().min(1).optional(),
    /** Search by meaning (docs/architecture/retrieval.md). With no provider, search is off. */
    EMBEDDING_PROVIDER: z.enum(LLM_PROVIDERS).optional(),
    EMBEDDING_MODEL: z.string().min(1).optional(),
    OLLAMA_BASE_URL: z.url().optional(),
    GROQ_API_KEY: z.string().min(1).optional(),
    GOOGLE_API_KEY: z.string().min(1).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    /** Any service that speaks OpenAI's API; its key is optional. */
    OPENAI_COMPATIBLE_BASE_URL: z.url().optional(),
    OPENAI_COMPATIBLE_API_KEY: z.string().min(1).optional(),
  })
  .superRefine(checkOutsideDataDir)
  .refine((env) => !env.EXTRACTION_PROVIDER || env.EXTRACTION_MODEL, {
    path: ['EXTRACTION_MODEL'],
    message: 'EXTRACTION_MODEL is required when EXTRACTION_PROVIDER is set',
  })
  .refine((env) => !env.ANALYSIS_PROVIDER || env.ANALYSIS_MODEL, {
    path: ['ANALYSIS_MODEL'],
    message: 'ANALYSIS_MODEL is required when ANALYSIS_PROVIDER is set',
  })
  .refine((env) => !env.EMBEDDING_PROVIDER || env.EMBEDDING_MODEL, {
    path: ['EMBEDDING_MODEL'],
    message: 'EMBEDDING_MODEL is required when EMBEDDING_PROVIDER is set',
  })
  .refine(
    (env) =>
      env.OPENAI_COMPATIBLE_BASE_URL ||
      ![env.EXTRACTION_PROVIDER, env.ANALYSIS_PROVIDER, env.EMBEDDING_PROVIDER].includes(
        'openai_compatible',
      ),
    {
      path: ['OPENAI_COMPATIBLE_BASE_URL'],
      message: 'OPENAI_COMPATIBLE_BASE_URL is required for the openai_compatible provider',
    },
  )
  .transform((env, ctx) => {
    const database = databaseOf(env);
    if (!database) {
      ctx.issues.push({
        code: 'custom',
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL is required when DB_DRIVER is postgres',
        input: env.DATABASE_URL,
      });
      return z.NEVER;
    }
    return {
      ...env,
      database,
      BACKUPS_ENABLED: env.BACKUPS_ENABLED
        ? env.BACKUPS_ENABLED === 'true'
        : env.DB_DRIVER === 'pglite',
    };
  });

export type ServerEnv = z.infer<typeof envSchema>;

/** Empty values count as unset, so `.env.example` can be copied as it is. */
export function loadEnv(source: Record<string, string | undefined>): ServerEnv {
  const set = Object.entries(source).filter(([, value]) => value !== '');
  const parsed = envSchema.safeParse(Object.fromEntries(set));
  if (parsed.success) return parsed.data;
  // Zod's messages say what was expected, never the value, which can be a secret.
  const problems = parsed.error.issues.map(({ path, message }) => {
    const name = path.join('.');
    return message.includes(name) ? message : `${name}: ${message}`;
  });
  throw new ValidationError('server_settings_invalid', problems.join('. '));
}

/** Where the key of the hub's own files is kept (src/hub-data/data-key.ts). */
export const hubDataKeySource = (env: ServerEnv) => ({
  configured: env.HUB_DATA_KEY,
  file: env.HUB_DATA_KEY_FILE,
});
