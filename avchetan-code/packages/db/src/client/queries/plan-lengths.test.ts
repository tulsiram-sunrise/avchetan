import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { seedCategoryId } from '../repos/categories';

describe('lengths to guess from', () => {
  it('reads logged durations and corrected plan items, newest first', async () => {
    const { store } = await openTestStore({ newId: () => crypto.randomUUID() });
    const { activities, dayPlans, tasks } = store.repos;
    const planDate = '2026-10-25';
    await store.write(async (tx) => {
      const log = (title: string, loggedDate: string, metrics: Record<string, unknown>) =>
        activities.create(tx, { title, loggedDate, metrics, categoryId: seedCategoryId('health') });
      await log('Gym', '2026-10-24', { duration_min: 50 });
      await log('Gym', '2026-10-26', { duration_min: 70 });
      await log('Run', '2026-10-26', { distance_km: 5 });
      await log('Gym', '2025-01-01', { duration_min: 5 });
      const gone = await log('Gym', '2026-10-26', { duration_min: 90 });
      await activities.softDelete(tx, gone.id);

      const task = await tasks.create(tx, { title: 'Report' });
      const placed = { kind: 'work', lengthMin: 30, fixed: false, lengthSource: 'ai' } as const;
      await dayPlans.save(tx, {
        planDate,
        freeHours: [],
        items: [
          { ...placed, taskId: task.id, title: null, startMin: 600, part: null },
          { ...placed, taskId: null, title: 'Walk', startMin: 700, part: null },
        ],
      });
      // Only the corrected one counts.
      const plan = await dayPlans.on(tx, planDate);
      await dayPlans.setActual(tx, plan?.items[0]?.item.id ?? '', 95);
    });
    expect(await store.queries.lengthSamples(store.db, '2026-01-01')).toEqual([
      { title: 'Gym', minutes: 70 },
      { title: 'Report', minutes: 95 },
      { title: 'Gym', minutes: 50 },
    ]);
  });
});
