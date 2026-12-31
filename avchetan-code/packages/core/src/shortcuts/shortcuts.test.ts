import { type ClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import type { ShortcutBody } from '@avchetan/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { buildCaptureInput } from '../capture';
import { loadCorrectionPool } from '../extraction/corrections';
import { runWrite } from '../writes/actions';
import { captureEntry } from './capture';
import { loadShortcuts, matchShortcut, readShortcutText, shortcutText } from './match';

let store: ClientStore;
beforeEach(async () => {
  ({ store } = await openTestStore());
});

const GYM: ShortcutBody = {
  title: 'Workout',
  categoryId: seedCategoryId('health'),
  projectId: null,
  tagPaths: [],
  metrics: { duration_min: 60 },
  numberMetric: 'duration_min',
};
const teach = (name: string, body: Partial<ShortcutBody> = {}) =>
  store.write((tx) =>
    store.repos.recipes.save(tx, { kind: 'shortcut', name, body: { ...GYM, ...body } }),
  );
const capture = (text: string, context?: Record<string, unknown>) =>
  captureEntry(
    store,
    buildCaptureInput(text, {
      source: 'desktop_text',
      capturedTz: 'UTC',
      ...(context ? { context } : {}),
    }),
  );
const itemsOf = async (id: string) =>
  (await store.queries.extractedFrom(store.db, [id])).activities;
const match = async (text: string) => matchShortcut(text, await loadShortcuts(store));

describe('readShortcutText', () => {
  it('takes a word, or a word and a number, and nothing else', () => {
    expect(readShortcutText('  GYM ')).toEqual({ name: 'gym', number: null });
    expect(readShortcutText('gym 45')).toEqual({ name: 'gym', number: 45 });
    expect(readShortcutText('run  5.5')).toEqual({ name: 'run', number: 5.5 });
    for (const text of ['', 'gym was closed today', 'gym 45 min', 'gym -5', 'gym 1,000']) {
      expect(readShortcutText(text)).toBeNull();
    }
  });
});

describe('matchShortcut', () => {
  it('says what Enter will save', async () => {
    await teach('gym', { tagPaths: ['fitness'] });
    const found = await match('Gym 45');
    expect(found && shortcutText(found)).toBe('Workout · Duration: 45 min · Health · #fitness');
  });

  it('leaves a number it can’t use to the AI', async () => {
    await teach('gym', { numberMetric: null });
    await teach('nap');
    expect(await match('gym')).not.toBeNull();
    expect(await match('gym 45')).toBeNull();
    // More minutes than a duration may have.
    expect(await match('nap 999999999')).toBeNull();
  });

  it('skips one that is off, or whose category or project is gone', async () => {
    const off = await teach('off');
    await store.write((tx) => store.repos.recipes.setEnabled(tx, off.id, false));
    const [old, project] = await store.write(async (tx) => [
      await store.repos.categories.create(tx, { name: 'Old', description: '', origin: 'user' }),
      await store.repos.projects.create(tx, { name: 'Shed' }),
    ]);
    await teach('cat', { categoryId: old.id });
    await teach('proj', { projectId: project.id });
    expect((await loadShortcuts(store)).map(({ name }) => name)).toEqual(['cat', 'proj']);
    await store.write(async (tx) => {
      await store.repos.categories.archive(tx, old.id);
      await store.repos.projects.archive(tx, project.id);
    });
    expect(await loadShortcuts(store)).toEqual([]);
  });

  it('follows a merged category', async () => {
    const old = await store.write((tx) =>
      store.repos.categories.create(tx, { name: 'Old', description: '', origin: 'user' }),
    );
    await teach('gym', { categoryId: old.id });
    await store.write((tx) => store.repos.categories.merge(tx, old.id, seedCategoryId('workout')));
    expect((await match('gym'))?.shortcut.category).toMatchObject({ name: 'Workout' });
  });
});

describe('captureEntry', () => {
  it('saves the typed text and its activity together, organized, with no model', async () => {
    const recipe = await teach('gym', { tagPaths: ['fitness'] });
    const log = await capture('Gym 45');
    expect(log).toMatchObject({
      content: 'Gym 45',
      status: 'processed',
      extractionModel: `shortcut:${recipe.id}`,
      extractionVersion: null,
      privacy: 'normal',
    });
    const [activity] = await itemsOf(log.id);
    expect(activity).toMatchObject({
      title: 'Workout',
      categoryId: seedCategoryId('health'),
      metrics: { duration_min: 45 },
      loggedDate: log.capturedAt.slice(0, 10),
    });
    const tags = await store.repos.tags.forTarget(store.db, 'activity', activity?.id ?? '');
    expect(tags.map((tag) => tag.path)).toEqual(['fitness']);
    expect(await store.queries.pendingCount(store.db)).toBe(0);
  });

  it('leaves everything else to the AI', async () => {
    await teach('gym');
    for (const text of ['gym was closed today', 'swim', 'gym #fun']) {
      expect((await capture(text)).status).toBe('pending_llm');
    }
  });

  it('never loses the words when the shortcut fails', async () => {
    await teach('gym');
    vi.spyOn(store.repos.extraction, 'apply').mockRejectedValueOnce(new Error('broken'));
    const log = await capture('gym');
    expect(log).toMatchObject({ content: 'gym', status: 'pending_llm' });
    expect(await store.queries.recentRawLogs(store.db, { limit: 5 })).toHaveLength(1);
  });

  it('makes the entry private when one of its tags is', async () => {
    const tag = await store.write((tx) => store.repos.tags.ensurePath(tx, 'health'));
    await store.write((tx) => store.repos.tags.setMakesPrivate(tx, tag.id, true));
    await teach('pill', { tagPaths: ['health/meds'] });
    expect((await capture('pill')).privacy).toBe('local_only');
  });

  it('uses the window rule’s project unless it has its own', async () => {
    const [shed, site] = await store.write(async (tx) => [
      await store.repos.projects.create(tx, { name: 'Shed' }),
      await store.repos.projects.create(tx, { name: 'Site' }),
    ]);
    const context = {
      rule_matches: [{ rule_id: seedCategoryId('work'), project_id: shed.id, tag_paths: [] }],
    };
    await teach('gym');
    await teach('page', { projectId: site.id });
    const projectOf = async (text: string) =>
      (await itemsOf((await capture(text, context)).id))[0]?.projectId;
    expect(await projectOf('gym')).toBe(shed.id);
    expect(await projectOf('page')).toBe(site.id);
  });

  it('teaches the AI nothing when its activity is edited', async () => {
    await teach('gym');
    const log = await capture('gym');
    const [activity] = await itemsOf(log.id);
    await runWrite(
      { store, today: () => '2026-12-31', textSource: 'desktop_text' },
      'activity.edit',
      {
        id: activity?.id ?? '',
        title: 'Leg day',
      },
    );
    expect((await itemsOf(log.id))[0]?.title).toBe('Leg day');
    expect(await loadCorrectionPool(store, { includePrivate: true })).toEqual([]);
  });

  it('is not organized again for a newer prompt, but is when asked', async () => {
    await teach('slept');
    const log = await capture('slept');
    const older = () =>
      store.queries.olderEntriesMentioning(store.db, { version: 99, words: ['slept'] });
    expect(await older()).toEqual([]);
    await store.write((tx) => store.repos.rawLogs.requeue(tx, log.id));
    expect(await store.queries.pendingCount(store.db)).toBe(1);
  });

  it('goes with its activity when the entry is taken back', async () => {
    await teach('gym');
    const log = await capture('gym');
    await store.write((tx) => store.repos.rawLogs.softDelete(tx, log.id));
    expect(await itemsOf(log.id)).toEqual([]);
  });
});
