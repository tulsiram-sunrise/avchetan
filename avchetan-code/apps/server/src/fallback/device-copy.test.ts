import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rawLogs } from '@avchetan/db/sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  type DeviceCopy,
  type DeviceCopyOptions,
  openDeviceCopy,
  removeReadableCopy,
  sealedCopyPath,
} from './device-copy';

const SECRET = 'a made-up private thought';
const KEY = Buffer.alloc(32, 1);
const SERVER = '0192d3b0-0000-7000-8000-000000000001';
const START = Date.parse('2026-10-26T10:00:00.000Z');
const HOUR = 60 * 60 * 1000;

let folder: string;
let file: string;
let sealed: string;
let nowMs: number;
let copies: DeviceCopy[];

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'avchetan-copy-'));
  file = join(folder, 'server-device.db');
  sealed = sealedCopyPath(file);
  nowMs = START;
  copies = [];
});
afterEach(async () => {
  for (const each of copies) await each.close();
  rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
});

async function open(options: Partial<DeviceCopyOptions> = {}): Promise<DeviceCopy> {
  const copy = await openDeviceCopy({
    serverId: SERVER,
    dataEpoch: 'epoch-1',
    file,
    copyKey: KEY,
    wallClock: () => nowMs,
    ...options,
  });
  copies.push(copy);
  return copy;
}

async function close(copy: DeviceCopy) {
  copies.splice(copies.indexOf(copy), 1);
  await copy.close();
}

/** An entry, and the cursor a pull that brought it would leave. */
async function pulled(copy: DeviceCopy, cursor: number, content = SECRET) {
  await copy.store.write((tx) =>
    copy.store.repos.rawLogs.capture(tx, { content, source: 'mobile_text', capturedTz: 'UTC' }),
  );
  await copy.store.sync.setStates({
    server_id: SERVER,
    data_epoch: 'epoch-1',
    pull_cursor: String(cursor),
  });
}

const entries = (copy: DeviceCopy) => copy.store.db.$count(rawLogs);
const readableFiles = () =>
  readdirSync(folder).filter((name) => readFileSync(join(folder, name)).includes(SECRET));
const savedAgain = (before: Buffer | null) =>
  vi.waitFor(() => {
    const now = existsSync(sealed) ? readFileSync(sealed) : null;
    if (!now || (before && now.equals(before))) throw new Error('not saved yet');
    return now;
  });
/** Long enough for a save that shouldn't happen. */
const aMoment = () => new Promise((resolve) => setTimeout(resolve, 100));

describe("the server device's copy, encrypted (v0.11.1)", () => {
  it('is kept across a restart, with nothing readable on disk', async () => {
    const first = await open();
    await pulled(first, 7);
    expect(readdirSync(folder)).toEqual([]);
    await close(first);

    expect(readdirSync(folder)).toEqual(['server-device.db.encrypted']);
    expect(readableFiles()).toEqual([]);
    expect(readFileSync(sealed).includes('SQLite format 3')).toBe(false);
    const again = await open();
    expect(await entries(again)).toBe(1);
    expect(await again.store.sync.getState('pull_cursor')).toBe('7');

    // A loaded copy can still grow, and be saved and loaded again.
    for (let n = 0; n < 50; n++) await pulled(again, 8 + n, `${SECRET} `.repeat(200));
    await close(again);
    expect(await entries(await open())).toBe(51);
  });

  it('saves after many changes at once, and otherwise at most once an hour', async () => {
    const copy = await open();
    await pulled(copy, 6_000);
    copy.synced();
    const first = await savedAgain(null);

    await pulled(copy, 6_001);
    copy.synced();
    await aMoment();
    expect(readFileSync(sealed).equals(first)).toBe(true);

    nowMs += HOUR;
    copy.synced();
    const second = await savedAgain(first);

    // Nothing came since: a quiet hub doesn't write its whole copy every hour.
    nowMs += HOUR;
    copy.synced();
    await aMoment();
    expect(readFileSync(sealed).equals(second)).toBe(true);
  });

  it('saves on stop only what changed, a pull of everything again included', async () => {
    const first = await open();
    await pulled(first, 7);
    await first.store.sync.ackOutbox(await first.store.sync.listOutbox());
    await close(first);
    const before = readFileSync(sealed);

    await close(await open());
    expect(readFileSync(sealed).equals(before)).toBe(true);

    const updated = await open();
    await updated.store.sync.setState('pulled_columns', 'columns of a newer version');
    updated.synced();
    await savedAgain(before);
  });

  it('starts from the last save after a crash', async () => {
    const copy = await open();
    await pulled(copy, 6_000);
    copy.synced();
    const saved = await savedAgain(null);
    await pulled(copy, 6_001);

    // As a killed hub leaves it: the last save, and a part of the next one.
    const crashed = join(folder, 'crashed.db');
    writeFileSync(sealedCopyPath(crashed), saved);
    writeFileSync(`${sealedCopyPath(crashed)}.partial`, saved.subarray(0, 1_000));
    const again = await open({ file: crashed });

    expect(await entries(again)).toBe(1);
    expect(await again.store.sync.getState('pull_cursor')).toBe('6000');
  });

  it('never saves half of a change that is still being written', async () => {
    const copy = await open();
    await pulled(copy, 6_000);
    let finish = () => {};
    const waiting = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const change = copy.store.write(async (tx) => {
      const { rawLogs: repo } = copy.store.repos;
      await repo.capture(tx, { content: 'one', source: 'mobile_text', capturedTz: 'UTC' });
      await waiting;
      await repo.capture(tx, { content: 'two', source: 'mobile_text', capturedTz: 'UTC' });
    });
    const closed = close(copy);
    await aMoment();
    expect(existsSync(sealed)).toBe(false);
    finish();
    await Promise.all([change, closed]);

    expect(await entries(await open())).toBe(3);
  });

  it.each([
    ['a changed byte', () => flipByte(sealed, 5_000), KEY],
    ['a file cut short', () => truncateSync(sealed, 5_000), KEY],
    ['a file that is something else', () => writeFileSync(sealed, 'x'), KEY],
    ["another hub's key", () => {}, Buffer.alloc(32, 2)],
  ])('starts again from nothing with %s', async (_what, damage, copyKey) => {
    const first = await open();
    await pulled(first, 7);
    await close(first);
    damage();

    const again = await open({ copyKey });
    expect(await entries(again)).toBe(0);
    await pulled(again, 9);
    await close(again);
    expect(await entries(await open({ copyKey }))).toBe(1);
  });

  it('starts again after the hub’s data was restored or moved in', async () => {
    const first = await open();
    await pulled(first, 7);
    await close(first);
    expect(await entries(await open({ dataEpoch: 'epoch-2' }))).toBe(0);
  });

  it('works on when the disk refuses a save', async () => {
    const copy = await open({ file: join(folder, 'gone', 'server-device.db') });
    await pulled(copy, 6_000);
    rmSync(join(folder, 'gone'), { recursive: true });
    copy.synced();
    await aMoment();
    expect(await entries(copy)).toBe(1);
    await close(copy);
  });

  it('deletes the readable copy from before, and one set aside', async () => {
    const readable = await open({ copyKey: undefined });
    await pulled(readable, 7);
    await close(readable);
    writeFileSync(`${file}.broken`, SECRET);
    writeFileSync(`${file}.broken-wal`, SECRET);
    writeFileSync(`${file}-wal`, SECRET);
    expect(readableFiles().length).toBeGreaterThan(0);

    removeReadableCopy(file);

    expect(readdirSync(folder)).toEqual([]);
  });

  it('is removed when the hub’s data is readable again, after an old snapshot', async () => {
    const encrypted = await open();
    await pulled(encrypted, 7);
    await close(encrypted);
    expect(existsSync(sealed)).toBe(true);
    await open({ copyKey: undefined });
    expect(existsSync(sealed)).toBe(false);
  });
});

function flipByte(path: string, at: number) {
  const bytes = readFileSync(path);
  bytes[at] = (bytes[at] ?? 0) ^ 1;
  writeFileSync(path, bytes);
}
