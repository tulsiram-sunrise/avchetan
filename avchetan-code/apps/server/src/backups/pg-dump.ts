import { spawn } from 'node:child_process';
import { createGzip } from 'node:zlib';
import { DbError } from '@avchetan/shared';

/**
 * The libpq variables for the database at `url`. The connection goes in `PG*` variables, never
 * arguments, so the password isn't in the process list.
 */
export function pgDumpEnv(url: string): Record<string, string> {
  const parsed = new URL(url);
  return {
    PGHOST: decodeURIComponent(parsed.hostname),
    PGPORT: parsed.port || '5432',
    PGUSER: decodeURIComponent(parsed.username),
    PGPASSWORD: decodeURIComponent(parsed.password),
    PGDATABASE: decodeURIComponent(parsed.pathname.slice(1)),
    PGSSLMODE: parsed.searchParams.get('sslmode') ?? 'prefer',
  };
}

/**
 * What pg_dump gets from the server's environment: where programs are and the locale, plus any
 * `PG*` settings the operator made (a CA file, say). Never the rest, which holds the hub's key
 * and API keys (Day 16 security review).
 */
export function pgDumpBaseEnv(from: NodeJS.ProcessEnv): Record<string, string> {
  const kept = ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME', 'LANG', 'LC_ALL', 'TZ'];
  return Object.fromEntries(
    Object.entries(from).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && (kept.includes(entry[0]) || entry[0].startsWith('PG')),
    ),
  );
}

/**
 * A gzipped `pg_dump` of the database at `url`, for the Cloud server's daily backup (the server
 * image carries the Postgres client).
 */
export function pgDump(url: string, program = 'pg_dump'): Promise<Uint8Array> {
  const env = { ...pgDumpBaseEnv(process.env), ...pgDumpEnv(url) };
  return new Promise((resolve, reject) => {
    const child = spawn(program, ['--no-owner'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const gzip = createGzip();
    const chunks: Buffer[] = [];
    let stderrBytes = 0;
    child.stdout.pipe(gzip);
    gzip.on('data', (chunk: Buffer) => chunks.push(chunk));
    // Only its size is kept: pg_dump's messages can name tables and the database.
    child.stderr.on('data', (chunk: Buffer) => {
      stderrBytes += chunk.length;
    });
    const failed = (cause: unknown) =>
      reject(new DbError('backup_failed', 'Couldn’t back up the database', { cause }));
    child.on('error', failed);
    gzip.on('error', failed);
    let exitCode: number | null = null;
    let gzipDone = false;
    const settle = () => {
      if (exitCode === null || !gzipDone) return;
      if (exitCode === 0) resolve(new Uint8Array(Buffer.concat(chunks)));
      else failed(new Error(`pg_dump exited with ${exitCode} (${stderrBytes} bytes of messages)`));
    };
    gzip.on('end', () => {
      gzipDone = true;
      settle();
    });
    child.on('close', (code) => {
      exitCode = code ?? 1;
      settle();
    });
  });
}
