/** Run by the forced-kill test: writes rows, saying each number once the database confirmed it. */
import { PGlite } from '@electric-sql/pglite';
import { durableStartParams, EncryptedFilesystem } from './encrypted-filesystem';

const [folder = '', key = ''] = process.argv.slice(2);
const db = await PGlite.create({
  fs: new EncryptedFilesystem(folder, Buffer.from(key, 'hex')),
  startParams: durableStartParams(PGlite.defaultStartParams),
});
await db.exec('create table if not exists rows (id serial primary key, text text)');
for (;;) {
  const { rows } = await db.query<{ id: number }>(
    "insert into rows (text) values (repeat('a private thought ', 40)) returning id",
  );
  process.stdout.write(`${rows[0]?.id}\n`);
}
