import { describe, expect, it } from 'vitest';
import { loadEnv } from './env';

const hub = { DB_DRIVER: 'pglite' };

describe('loadEnv', () => {
  it('keeps running when stdin closes unless the desktop app asks otherwise (ADR-0024)', () => {
    expect(loadEnv(hub).SHUTDOWN_ON_STDIN_CLOSE).toBe(false);
    expect(loadEnv({ ...hub, SHUTDOWN_ON_STDIN_CLOSE: 'true' }).SHUTDOWN_ON_STDIN_CLOSE).toBe(true);
    expect(() => loadEnv({ ...hub, SHUTDOWN_ON_STDIN_CLOSE: 'yes' })).toThrow();
  });

  it('gives the database to open, and needs an address for Postgres', () => {
    expect(loadEnv({ ...hub, PGLITE_DATA_DIR: '/data' }).database).toEqual({
      driver: 'pglite',
      dataDir: '/data',
    });
    // Made up: no real host.
    const url = 'postgresql://avchetan@db.example:5432/avchetan';
    expect(loadEnv({ DATABASE_URL: url }).database).toEqual({ driver: 'postgres', url });
    expect(() => loadEnv({})).toThrow(/DATABASE_URL is required/);
  });

  it('keeps the server device in memory unless given a file outside the PGlite folder', () => {
    expect(loadEnv(hub).SERVER_DEVICE_FILE).toBeUndefined();
    const data = { ...hub, PGLITE_DATA_DIR: '/data' };
    expect(loadEnv({ ...data, SERVER_DEVICE_FILE: '/device/copy.db' }).SERVER_DEVICE_FILE).toBe(
      '/device/copy.db',
    );
    expect(
      loadEnv({ ...data, SERVER_DEVICE_FILE: '/data-device/copy.db' }).SERVER_DEVICE_FILE,
    ).toBe('/data-device/copy.db');
    expect(() => loadEnv({ ...data, SERVER_DEVICE_FILE: '/data/copy.db' })).toThrow(
      /outside PGLITE_DATA_DIR/,
    );
    expect(() => loadEnv({ ...data, SERVER_DEVICE_FILE: '/data' })).toThrow();
  });

  it('takes a place for the hub data key, but never inside the data folder', () => {
    const data = { ...hub, PGLITE_DATA_DIR: '/data' };
    expect(loadEnv(data).HUB_DATA_KEY_FILE).toBeUndefined();
    expect(loadEnv({ ...data, HUB_DATA_KEY_FILE: '/secrets/key.txt' }).HUB_DATA_KEY_FILE).toBe(
      '/secrets/key.txt',
    );
    expect(() => loadEnv({ ...data, HUB_DATA_KEY_FILE: '/data/key.txt' })).toThrow(
      /outside PGLITE_DATA_DIR/,
    );
    expect(() => loadEnv({ ...data, HUB_DATA_KEY: 'short' })).toThrow(/HUB_DATA_KEY/);
  });

  it.each(['BACKUP_DIR', 'HUB_SECRET_KEY_FILE', 'SYNC_TOKEN_FILE'])(
    'refuses %s inside the data folder, which encrypting clears',
    (name) => {
      const data = { ...hub, PGLITE_DATA_DIR: '/data' };
      expect(() => loadEnv({ ...data, [name]: '/data/inside' })).toThrow(/outside PGLITE_DATA_DIR/);
      expect(() => loadEnv({ ...data, [name]: '/elsewhere/inside' })).not.toThrow();
    },
  );

  it('says which setting is wrong, and never its value', () => {
    const wrong = () => loadEnv({ ...hub, PORT: '99999999', HUB_SECRET_KEY: 'too-short-secret' });
    expect(wrong).toThrow(expect.objectContaining({ code: 'server_settings_invalid' }));
    expect(wrong).toThrow(/HUB_SECRET_KEY: Expected a key.*PORT: /);
    expect(wrong).not.toThrow(/too-short-secret|99999999/);
  });

  it('leaves alone a file setting that is not used', () => {
    const data = { ...hub, PGLITE_DATA_DIR: '/data', HUB_SECRET_KEY_FILE: '/data/key.txt' };
    expect(() => loadEnv({ ...data, HUB_SECRET_KEY: 'k'.repeat(43) })).not.toThrow();
  });
});
