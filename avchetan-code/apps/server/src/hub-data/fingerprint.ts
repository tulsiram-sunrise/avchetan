import type { PGlite } from '@electric-sql/pglite';

/** Each table's number of rows and a sum over what is in them, whatever their order. */
export type Fingerprint = Record<string, string>;

export async function fingerprint(db: PGlite): Promise<Fingerprint> {
  const { rows: tables } = await db.query<{ name: string }>(`
    select format('%I.%I', n.nspname, c.relname) as name
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where c.relkind = 'r' and n.nspname not in ('pg_catalog', 'information_schema')
      and n.nspname not like 'pg\\_%'
    order by 1`);
  const found: Fingerprint = {};
  for (const { name } of tables) {
    const { rows } = await db.query<{ print: string }>(
      `select count(*) || ':' || coalesce(sum(hashtextextended(t::text, 0)), 0) as print
       from ${name} t`,
    );
    found[name] = rows[0]?.print ?? '';
  }
  return found;
}

export function sameFingerprint(a: Fingerprint, b: Fingerprint): boolean {
  const names = Object.keys(a);
  return names.length === Object.keys(b).length && names.every((name) => a[name] === b[name]);
}
