import { entityTags, seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it, vi } from 'vitest';
import { createCaptureService } from './capture';

describe('capture service', () => {
  it('saves a pending desktop capture with explicit tags and privacy', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService({ store, timeZone: () => 'Asia/Kolkata' });

    const rawLog = await service.capture('Knee felt sore after the run #health/knee !private');

    expect(rawLog).toMatchObject({
      status: 'pending_llm',
      source: 'desktop_text',
      capturedTz: 'Asia/Kolkata',
      privacy: 'local_only',
      originDeviceId: store.deviceId,
    });
    const links = await store.db.select().from(entityTags);
    expect(links.filter((link) => link.targetId === rawLog.id)).toHaveLength(1);
    expect(await store.sync.listOutbox()).not.toHaveLength(0);
  });

  it('saves dictated text as a voice entry', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService({ store, timeZone: () => 'UTC' });

    const rawLog = await service.capture('आज gym गया', null, null, true);

    expect(rawLog).toMatchObject({ source: 'desktop_voice', content: 'आज gym गया' });
  });

  it('saves a shortcut organized, or as a normal entry when asked', async () => {
    const { store } = await openTestStore();
    const body = {
      title: 'Workout',
      categoryId: seedCategoryId('health'),
      projectId: null,
      tagPaths: [],
      metrics: { duration_min: 60 },
      numberMetric: 'duration_min',
    };
    await store.write((tx) =>
      store.repos.recipes.save(tx, { kind: 'shortcut', name: 'gym', body }),
    );
    const service = createCaptureService({ store, timeZone: () => 'UTC' });

    expect((await service.capture('gym 45')).status).toBe('processed');
    expect((await service.capture('gym 45', null, null, false, true)).status).toBe('pending_llm');
    // Dictated: a stray word there is more likely.
    expect((await service.capture('gym', null, null, true)).status).toBe('pending_llm');
    const copied = { kind: 'attached', text: 'made up', cut: false } as const;
    expect((await service.capture('gym', null, copied)).status).toBe('pending_llm');
  });

  it('returns while organizing and sync are still running', async () => {
    const { store } = await openTestStore();
    // Work that never finishes, like a model or a hub that doesn't answer.
    const afterCapture = vi.fn(() => new Promise<void>(() => {}));

    const rawLog = await createCaptureService({
      store,
      timeZone: () => 'UTC',
      afterCapture,
    }).capture('Drank water');

    expect(rawLog.status).toBe('pending_llm');
    expect(afterCapture).toHaveBeenCalledTimes(1);
  });

  it('keeps the entry when the work after it fails', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService({
      store,
      timeZone: () => 'UTC',
      afterCapture: () => Promise.reject(new Error('offline')),
    });

    await service.capture('Drank water');

    expect(await store.queries.pendingCount(store.db)).toBe(1);
  });

  it('records how long each capture took', async () => {
    const { store } = await openTestStore();
    let now = 0;
    const service = createCaptureService({
      store,
      timeZone: () => 'UTC',
      perfNow: () => {
        now += 3;
        return now;
      },
    });

    await service.capture('one');
    await service.capture('two');

    expect(service.timings.count()).toBe(2);
    expect(service.timings.p95()).toBe(3);
  });

  it('rejects an empty capture without writing', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService({ store, timeZone: () => 'UTC' });

    await expect(service.capture('   ')).rejects.toMatchObject({ code: 'empty_capture' });
    expect(await store.queries.pendingCount(store.db)).toBe(0);
  });
});
