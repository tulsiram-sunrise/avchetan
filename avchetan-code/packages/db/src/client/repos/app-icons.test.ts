import { describe, expect, it } from 'vitest';
import { openTestStore, testIconPng } from '../../../testing';
import { APP_ICON_PNG_START, MAX_APP_ICON_BYTES } from '../../schema/app-icon';
import { appIcons } from '../../schema/sqlite/tables';
import { appIconId } from './app-icons';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];
const save = (store: Store, app: string, png: string) =>
  store.write((tx) => store.repos.appIcons.save(tx, app, png));

describe('app icons', () => {
  it('checks the size from the start of the file: a 48 × 48 PNG header', () => {
    const bytes = Buffer.from(APP_ICON_PNG_START, 'base64');
    expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(bytes.subarray(12, 16).toString('latin1')).toBe('IHDR');
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([48, 48]);
  });

  it('writes an icon once, and again only when it changes', async () => {
    const { store } = await openTestStore();
    const first = await save(store, 'Code.exe', testIconPng('a'));
    expect(first?.id).toBe(appIconId('CODE.EXE'));
    await store.sync.ackOutbox(await store.sync.listOutbox());

    expect(await save(store, 'code.exe', testIconPng('a'))).toBeNull();
    expect(await store.sync.listOutbox()).toEqual([]);

    await save(store, 'Code.exe', testIconPng('b'));
    const icons = await store.repos.appIcons.list(store.db);
    expect(icons.map(({ app, png }) => [app, png])).toEqual([['Code.exe', testIconPng('b')]]);
    expect(await store.sync.listOutbox()).toHaveLength(1);
  });

  it('leaves an icon another device saved, so two PCs never take turns replacing it', async () => {
    const { store } = await openTestStore();
    const row = await save(store, 'Code.exe', testIconPng('a'));
    await store.db.update(appIcons).set({ updatedByDevice: 'other-pc' });
    expect(row).not.toBeNull();
    expect(await save(store, 'Code.exe', testIconPng('b'))).toBeNull();
  });

  it('refuses another size, too many bytes and anything that is not a PNG', async () => {
    const { store } = await openTestStore();
    const bad = [
      '',
      'not base64!',
      Buffer.from('<svg/>').toString('base64'),
      testIconPng('a').replace('ADAAAAAw', 'ACAAAAAg'),
      testIconPng('a', MAX_APP_ICON_BYTES + 100),
    ];
    for (const png of bad) {
      await expect(save(store, 'Code.exe', png)).rejects.toMatchObject({ code: 'invalid_input' });
    }
    expect(await store.repos.appIcons.list(store.db)).toEqual([]);
  });

  it('keeps nothing of a deleted icon, and saves it again when the app is back', async () => {
    const { store } = await openTestStore();
    await save(store, 'Code.exe', testIconPng('a'));
    expect(await store.write((tx) => store.repos.appIcons.deleteAll(tx))).toBe(1);
    const [tombstone] = await store.db.select().from(appIcons);
    expect(tombstone).toMatchObject({ app: '', png: '', contentHash: '' });
    expect(tombstone?.deletedAt).not.toBeNull();

    await save(store, 'Code.exe', testIconPng('a'));
    expect(await store.repos.appIcons.list(store.db)).toHaveLength(1);
  });
});
