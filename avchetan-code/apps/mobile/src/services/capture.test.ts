import { seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { captureSource, createCaptureService } from './capture';

describe('capture', () => {
  it('saves one pending entry from the phone in its time zone', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService(store, () => 'Asia/Kolkata');

    const rawLog = await service.capture('walked for 20 minutes #health');

    expect(rawLog).toMatchObject({
      source: 'mobile_text',
      capturedTz: 'Asia/Kolkata',
      status: 'pending_llm',
    });
    expect(await store.queries.pendingCount(store.db)).toBe(1);
  });

  it('marks entries from the home-screen widget', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService(store, () => 'UTC');

    const rawLog = await service.capture('call the plumber', 'mobile_widget');

    expect(rawLog.source).toBe('mobile_widget');
  });

  it('marks dictated entries', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService(store, () => 'UTC');

    const rawLog = await service.capture('आज gym गया', 'mobile_voice');

    expect(rawLog).toMatchObject({ source: 'mobile_voice', content: 'आज gym गया' });
  });

  it('marks entries shared from another app', async () => {
    const { store } = await openTestStore();
    const service = createCaptureService(store, () => 'UTC');

    const rawLog = await service.capture(
      'a recipe link',
      captureSource({ spoken: false, from: 'share' }),
    );

    expect(rawLog.source).toBe('mobile_share');
  });
});

describe('capture shortcuts', () => {
  async function withGym() {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.recipes.save(tx, {
        kind: 'shortcut',
        name: 'gym',
        body: {
          title: 'Workout',
          categoryId: seedCategoryId('health'),
          projectId: null,
          tagPaths: [],
          metrics: { duration_min: 60 },
          numberMetric: 'duration_min',
        },
      }),
    );
    const service = createCaptureService(store, () => 'UTC');
    const activities = async (id: string) =>
      (await store.queries.extractedFrom(store.db, [id])).activities;
    return { service, activities };
  }

  it.each(['mobile_text', 'mobile_widget'] as const)(
    'log at once when typed: %s',
    async (source) => {
      const { service, activities } = await withGym();
      const rawLog = await service.capture('Gym 45', source);
      expect(rawLog).toMatchObject({ status: 'processed', source });
      expect(await activities(rawLog.id)).toMatchObject([
        { title: 'Workout', metrics: { duration_min: 45 } },
      ]);
    },
  );

  it.each(['mobile_voice', 'mobile_share'] as const)('are not used for %s', async (source) => {
    const { service } = await withGym();
    expect((await service.capture('gym', source)).status).toBe('pending_llm');
  });

  it('are not used when turned down, or for a longer entry', async () => {
    const { service } = await withGym();
    expect((await service.capture('gym', 'mobile_text', true)).status).toBe('pending_llm');
    expect((await service.capture('gym was closed today')).status).toBe('pending_llm');
  });
});

describe('captureSource', () => {
  it('follows how the screen was opened, and dictation wins', () => {
    expect(captureSource({ spoken: false })).toBe('mobile_text');
    expect(captureSource({ spoken: false, from: 'widget' })).toBe('mobile_widget');
    expect(captureSource({ spoken: false, from: 'share' })).toBe('mobile_share');
    expect(captureSource({ spoken: true, from: 'share' })).toBe('mobile_voice');
    expect(captureSource({ spoken: false, from: 'somewhere-else' })).toBe('mobile_text');
  });
});
