import { PGlite, type PGliteOptions } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite-pgvector';
import type { MemoryDisk } from './memory-disk';

/** Runs a database on a disk that loses power, and checks what is found after (tests only). */

export type OpenOn = (disk: MemoryDisk) => Pick<PGliteOptions, 'fs' | 'startParams'>;

/** The rows by ID; the version is in the text too, so a mixed-up row shows. */
type Rows = Map<number, number>;
/** The disk as found, and the rows it may hold: with or without the change that was under way. */
export type Cut = { disk: MemoryDisk; without: Rows; with: Rows };

const bodyOf = (id: number, version: number) =>
  `note ${id} v${version} ${'words '.repeat(id % 90)}`;
const vectorOf = (id: number, version: number) => `[${id % 7},${version % 5},${id % 3},1]`;
const valuesOf = (rows: Rows) =>
  [...rows].map(([id, v]) => `(${id}, ${v}, '${bodyOf(id, v)}', '${vectorOf(id, v)}')`).join(', ');

export function openOn(disk: MemoryDisk, on: OpenOn): Promise<PGlite> {
  return PGlite.create({ ...on(disk), extensions: { vector } });
}

export async function prepare(disk: MemoryDisk, on: OpenOn): Promise<void> {
  const db = await openOn(disk, on);
  await db.exec(`create extension vector;
    create table notes (id int primary key, version int not null, body text not null, near vector(4) not null);
    create index on notes (body);
    create index on notes using hnsw (near vector_l2_ops);`);
  await db.close();
}

/** One random change: the statement, and the rows once it is done. */
function randomChange(rows: Rows, random: () => number, newId: () => number) {
  const next = new Map(rows);
  const luck = random();
  if (luck < 0.05) return { statement: 'checkpoint', next };
  if (luck < 0.08) return { statement: 'vacuum notes', next };
  const ids = [...rows.keys()];
  const some = ids.filter(() => random() < 4 / ids.length);
  if (luck < 0.45 || some.length === 0) {
    const added: Rows = new Map();
    for (let left = 1 + Math.floor(random() * 12); left > 0; left -= 1) added.set(newId(), 1);
    for (const [id, version] of added) next.set(id, version);
    return { statement: `insert into notes values ${valuesOf(added)}`, next };
  }
  if (luck < 0.6) {
    for (const id of some) next.delete(id);
    return { statement: `delete from notes where id in (${some.join(', ')})`, next };
  }
  const changed: Rows = new Map(some.map((id) => [id, (rows.get(id) ?? 0) + 1]));
  for (const [id, version] of changed) next.set(id, version);
  const statement = `insert into notes values ${valuesOf(changed)} on conflict (id) do update
    set version = excluded.version, body = excluded.body, near = excluded.near`;
  return { statement, next };
}

/** Makes `changes` random changes, and cuts the power at about `chance` of the disk's writes. */
export async function cutsWhileWriting(
  disk: MemoryDisk,
  on: OpenOn,
  options: { changes: number; chance: number; random: () => number },
): Promise<Cut[]> {
  const { changes, chance, random } = options;
  const cuts: Cut[] = [];
  let rows: Rows = new Map();
  let next = rows;
  let lastId = 0;
  const db = await openOn(disk, on);
  disk.beforeChange = () => {
    if (random() < chance) cuts.push({ disk: disk.cut(random), without: rows, with: next });
  };
  for (let done = 0; done < changes; done += 1) {
    const change = randomChange(rows, random, () => {
      lastId += 1;
      return lastId;
    });
    next = change.next;
    await db.exec(change.statement);
    rows = next;
    // Just after the database confirmed it is when a lost change is worst.
    if (random() < chance * 4) cuts.push({ disk: disk.cut(random), without: rows, with: rows });
  }
  disk.beforeChange = () => {};
  await db.close();
  return cuts;
}

async function readRows(db: PGlite): Promise<Rows> {
  type Note = { id: number; version: number; body: string; near: string };
  const { rows } = await db.query<Note>('select id, version, body, near::text from notes');
  for (const { id, version, body, near } of rows) {
    const whole = body === bodyOf(id, version) && near === vectorOf(id, version);
    if (!whole) throw new Error(`row ${id} is damaged`);
  }
  return new Map(rows.map(({ id, version }) => [id, version]));
}

const same = (a: Rows, b: Rows) =>
  a.size === b.size && [...a].every(([id, version]) => b.get(id) === version);

async function checkIndexes(db: PGlite, rows: Rows): Promise<void> {
  await db.exec('set enable_seqscan = off');
  const count = async (query: string) => (await db.query<{ n: number }>(query)).rows[0]?.n;
  const byId = await count('select count(*)::int as n from notes where id > 0');
  const byBody = await count("select count(*)::int as n from notes where body > 'n'");
  if (byId !== rows.size || byBody !== rows.size) throw new Error('an index misses rows');
  await db.query("select id from notes order by near <-> '[1,1,1,1]' limit 5");
  await db.exec('reset enable_seqscan');
}

export type Outcome = 'ok' | 'lost' | 'damaged';

/**
 * Opens what a cut left. `lost`: it opens, but confirmed rows are missing or deleted ones are
 * back. `damaged`: it doesn't open, a row or index is broken, or it can't be written any more.
 * With `random`, the power also goes a second time while the database repairs itself.
 */
export async function outcomeOf(
  cut: Cut,
  on: OpenOn,
  random?: () => number,
): Promise<{ outcome: Outcome; why: string }> {
  let second: Cut | null = null;
  if (random) {
    cut.disk.beforeChange = () => {
      // The last one drawn is kept, so it falls anywhere in the repair.
      if (random() < 0.01) second = { ...cut, disk: cut.disk.cut(random) };
    };
  }
  try {
    let db = await openOn(cut.disk, on);
    cut.disk.beforeChange = () => {};
    if (second) return await outcomeOf(second, on);
    const rows = await readRows(db);
    if (!same(rows, cut.without) && !same(rows, cut.with)) {
      return { outcome: 'lost', why: `${rows.size} rows, not ${cut.without.size}` };
    }
    await checkIndexes(db, rows);
    const extra: Rows = new Map(rows).set(1_000_000, 1);
    await db.exec(`insert into notes values ${valuesOf(new Map([[1_000_000, 1]]))}`);
    await db.exec('reindex table notes');
    await db.close();
    db = await openOn(cut.disk, on);
    const again = same(await readRows(db), extra);
    await db.close();
    return again ? { outcome: 'ok', why: '' } : { outcome: 'lost', why: 'after reopening' };
  } catch (error) {
    return { outcome: 'damaged', why: error instanceof Error ? error.message : String(error) };
  }
}
