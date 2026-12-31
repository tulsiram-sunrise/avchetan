import type { PGlite } from '@electric-sql/pglite';

/** The recovery key's public half, or null: none made yet, or a snapshot from before v0.6.0. */
export async function readRecipient(client: PGlite): Promise<string | null> {
  const { rows: columns } = await client.query(`
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'server_meta'
      and column_name = 'recovery_recipient'`);
  if (columns.length === 0) return null;
  const { rows } = await client.query<{ recipient: string | null }>(
    'select recovery_recipient as recipient from server_meta limit 1',
  );
  return rows[0]?.recipient ?? null;
}
