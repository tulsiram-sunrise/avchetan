import { ManualScheduler } from '@avchetan/shared/testing';
import { describe, expect, it, vi } from 'vitest';
import {
  BACKUPS_KEPT,
  backupFileName,
  backupsToPrune,
  backupTag,
  startDailyBackups,
} from './backup';

const fileName = (date: string) => backupFileName(date, 'pc-3f9a');

const HOUR = 60 * 60_000;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('startDailyBackups', () => {
  it('backs up at start, once per day, and again when the date changes', async () => {
    const scheduler = new ManualScheduler();
    let today = '2026-11-03';
    const backup = vi.fn(async () => undefined);
    const stop = startDailyBackups({ scheduler, today: () => today, fileName, backup });
    await settle();
    expect(backup).toHaveBeenCalledWith('avchetan-pc-3f9a-2026-11-03.db.age', BACKUPS_KEPT);

    scheduler.advance(HOUR);
    await settle();
    expect(backup).toHaveBeenCalledTimes(1);

    today = '2026-11-04';
    scheduler.advance(HOUR);
    await settle();
    expect(backup).toHaveBeenLastCalledWith('avchetan-pc-3f9a-2026-11-04.db.age', BACKUPS_KEPT);
    expect(backup).toHaveBeenCalledTimes(2);

    stop();
    expect(scheduler.pending).toBe(0);
  });

  it('retries on the next check after a failure', async () => {
    const scheduler = new ManualScheduler();
    const backup = vi
      .fn()
      .mockRejectedValueOnce(new Error('disk full'))
      .mockResolvedValue(undefined);
    startDailyBackups({ scheduler, today: () => '2026-11-03', fileName, backup });
    await settle();
    scheduler.advance(HOUR);
    await settle();
    expect(backup).toHaveBeenCalledTimes(2);
    scheduler.advance(HOUR);
    await settle();
    expect(backup).toHaveBeenCalledTimes(2);
  });
});

describe('backupFileName', () => {
  it('names the file by the device and the local date', () => {
    const tag = backupTag('phone', '0192a000-0000-7000-8000-00000000AB12');
    expect(tag).toBe('phone-ab12');
    expect(backupFileName('2026-11-03', tag)).toBe('avchetan-phone-ab12-2026-11-03.db.age');
  });
});

describe('backupsToPrune (Day 16 security review)', () => {
  const name = (tag: string, day: number) =>
    backupFileName(`2026-12-${String(day).padStart(2, '0')}`, tag);

  it('keeps the newest of this device’s own, and never touches another device’s', () => {
    const mine = [1, 2, 3, 4].map((day) => name('pc-3f9a', day));
    const phone = [1, 2, 3, 4].map((day) => name('phone-ab12', day));

    expect(backupsToPrune([...mine, ...phone], name('pc-3f9a', 4), 2)).toEqual([
      name('pc-3f9a', 2),
      name('pc-3f9a', 1),
    ]);
  });

  it('never counts or deletes a file dated after the one just made', () => {
    const ahead = ['2099-01-01', '2099-01-02'].map((date) => backupFileName(date, 'pc-3f9a'));
    const mine = [3, 4].map((day) => name('pc-3f9a', day));

    expect(backupsToPrune([...ahead, ...mine], name('pc-3f9a', 4), 2)).toEqual([]);
  });

  it('prunes the date-only names from before, after this device’s own of the same day', () => {
    const names = [
      'avchetan-2026-12-01.db',
      'avchetan-2026-12-02.db.age',
      name('pc-3f9a', 2),
      name('pc-3f9a', 3),
    ];

    expect(backupsToPrune(names, name('pc-3f9a', 3), 2)).toEqual([
      'avchetan-2026-12-02.db.age',
      'avchetan-2026-12-01.db',
    ]);
    // In a folder the person picked, only encrypted files are ever removed.
    expect(backupsToPrune(names, name('pc-3f9a', 3), 2, true)).toEqual([
      'avchetan-2026-12-02.db.age',
    ]);
  });
});
