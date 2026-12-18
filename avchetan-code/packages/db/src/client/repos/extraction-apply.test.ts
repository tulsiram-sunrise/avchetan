import { describe, expect, it } from 'vitest';
import { openTestStore } from '../../../testing';
import { activities } from '../../schema/sqlite/tables';
import { type ExtractionPlan, NEW_CATEGORY } from './extraction';

describe('extraction.apply', () => {
  it('refuses an item in a new category the plan does not name, and saves nothing', async () => {
    const { store } = await openTestStore();
    const log = await store.write((tx) =>
      store.repos.rawLogs.capture(tx, {
        content: 'pottery class',
        source: 'mobile_text',
        capturedTz: 'UTC',
      }),
    );
    const plan: ExtractionPlan = {
      rawLogId: log.id,
      status: 'processed',
      model: 'mock:model',
      version: 8,
      activities: [
        {
          categoryId: NEW_CATEGORY,
          title: 'Pottery class',
          notes: null,
          metrics: {},
          loggedDate: '2026-12-19',
          occurredAt: null,
          projectId: null,
          tagPaths: [],
        },
      ],
      tasks: [],
      logTagPaths: [],
      entities: [],
      newCategory: null,
      categorySuggestion: null,
      choreTicks: [],
    };

    await expect(store.write((tx) => store.repos.extraction.apply(tx, plan))).rejects.toMatchObject(
      { code: 'llm_invalid_output' },
    );
    expect(await store.db.select().from(activities)).toEqual([]);
  });
});
