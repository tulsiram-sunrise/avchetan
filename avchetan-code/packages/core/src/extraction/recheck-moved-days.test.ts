import { seedCategoryId } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { addDays, localDate, weekdayOf } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import { recheckMovedDaysOnce } from './recheck-moved-days';

type Store = Awaited<ReturnType<typeof openTestStore>>['store'];

/** An organized entry whose activity sits on `day`. */
async function organized(store: Store, content: string, title: string, day: string) {
  return store.write(async (tx) => {
    const log = await store.repos.rawLogs.capture(tx, {
      content,
      source: 'mobile_text',
      capturedTz: 'UTC',
    });
    const activity = await store.repos.activities.create(tx, {
      rawLogId: log.id,
      categoryId: seedCategoryId('other'),
      title,
      loggedDate: day,
    });
    await tx.run(`update raw_logs set status = 'processed' where id = '${log.id}'` as never);
    return { log, activity };
  });
}

describe('recheckMovedDaysOnce', () => {
  it('organizes entries again whose activity the old check moved, once', async () => {
    const { store } = await openTestStore();
    const today = localDate(store.clock.now(), 'UTC');
    // Three days back, so the weekday is never today's.
    const day = addDays(today, -3);
    const weekday = weekdayOf(day);
    const slides = `Met Priya for lunch, promised to send her the slides by ${weekday}`;
    const moved = await organized(store, slides, 'Lunch with Priya', day);
    await organized(store, slides, 'Lunch with Priya', today);
    await organized(store, `Lunch with Priya on ${weekday}`, 'Lunch with Priya', day);

    expect(await recheckMovedDaysOnce(store)).toBe(1);
    const waiting = await store.db.query.rawLogs.findMany({ columns: { id: true, status: true } });
    expect(waiting.filter(({ status }) => status === 'pending_llm').map(({ id }) => id)).toEqual([
      moved.log.id,
    ]);
    expect(await recheckMovedDaysOnce(store)).toBe(0);
  });
});
