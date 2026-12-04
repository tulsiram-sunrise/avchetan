import { describe, expect, it } from 'vitest';
import { pgDump, pgDumpEnv } from './pg-dump';

describe('pgDumpEnv', () => {
  it('passes the connection in libpq variables, decoded', () => {
    expect(
      pgDumpEnv('postgres://made%40up:p%40ss@db.example.test:6543/avchetan?sslmode=require'),
    ).toEqual({
      PGHOST: 'db.example.test',
      PGPORT: '6543',
      PGUSER: 'made@up',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'avchetan',
      PGSSLMODE: 'require',
    });
  });

  it('defaults the port and the SSL mode', () => {
    expect(pgDumpEnv('postgres://u:p@postgres/avchetan')).toMatchObject({
      PGPORT: '5432',
      PGSSLMODE: 'prefer',
    });
  });
});

describe('pgDump', () => {
  it('says backup_failed when pg_dump is missing', async () => {
    await expect(
      pgDump('postgres://u:p@postgres/avchetan', 'avchetan-no-such-pg-dump'),
    ).rejects.toMatchObject({ code: 'backup_failed' });
  });
});
