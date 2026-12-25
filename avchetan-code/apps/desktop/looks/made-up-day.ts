import { type ExtractionPlan, openClientStore, seedCategoryId } from '@avchetan/db/sqlite';
import { createNodeSqliteExecutor } from '@avchetan/db/testing';

/**
 * A made-up day for the screenshot tests (docs/product/new-look.md §5): a fresh in-memory
 * database with a few entries, activities and tasks, and the native commands the pages call,
 * answered here in place of the app's Rust shell. Every word in it is invented.
 */

export const DAY = '2026-06-10';
/** The page's clock: the evening of DAY, in UTC (the browser runs in UTC too). */
export const NOW = `${DAY}T18:30:00.000Z`;

type Entry = {
  at: string;
  content: string;
  activities?: { slug: 'workout' | 'work' | 'diet' | 'health'; title: string; minutes?: number }[];
  tasks?: { title: string; dueDate: string | null }[];
};

const ENTRIES: Entry[] = [
  {
    at: '06:40',
    content: 'Morning run by the lake, 5 km #running',
    activities: [{ slug: 'workout', title: 'Run by the lake', minutes: 32 }],
  },
  {
    at: '08:15',
    content: 'Oats with banana and a coffee',
    activities: [{ slug: 'diet', title: 'Oats with banana' }],
  },
  {
    at: '10:05',
    content: 'Planning session for the garden project, sketched the beds',
    activities: [{ slug: 'work', title: 'Garden project planning', minutes: 90 }],
    tasks: [{ title: 'Order seeds for the new beds', dueDate: DAY }],
  },
  {
    at: '13:20',
    content: 'Lunch with Kabir, talked about the book club',
    activities: [{ slug: 'diet', title: 'Lunch with Kabir' }],
    tasks: [{ title: 'Send Kabir the reading list', dueDate: '2026-06-12' }],
  },
  {
    at: '16:45',
    content: 'Felt a bit tired after lunch, short walk helped',
    activities: [{ slug: 'health', title: 'Short walk', minutes: 15 }],
  },
  {
    at: '18:10',
    content: 'Wrote two pages of the travel journal',
    activities: [{ slug: 'work', title: 'Travel journal', minutes: 40 }],
  },
];

type Statement = { sql: string; params: unknown[] };

export async function openMadeUpDay() {
  const { raw, executor } = createNodeSqliteExecutor();
  let wallMs = Date.parse(`${DAY}T05:00:00.000Z`);
  const store = await openClientStore({ executor, wallClock: () => wallMs });

  await store.write(async (tx) => {
    for (const entry of ENTRIES) {
      wallMs = Date.parse(`${DAY}T${entry.at}:00.000Z`);
      const log = await store.repos.rawLogs.capture(tx, {
        content: entry.content,
        source: 'desktop_text',
        capturedTz: 'UTC',
        explicitTagPaths: entry.content.includes('#running') ? ['running'] : [],
      });
      wallMs += 5_000;
      const plan: ExtractionPlan = {
        rawLogId: log.id,
        status: 'processed',
        model: 'looks:made-up',
        version: 1,
        activities: (entry.activities ?? []).map((activity) => ({
          categoryId: seedCategoryId(activity.slug),
          title: activity.title,
          notes: null,
          metrics: activity.minutes ? { duration_min: activity.minutes } : {},
          loggedDate: DAY,
          projectId: null,
          tagPaths: [],
        })),
        tasks: (entry.tasks ?? []).map((task) => ({
          categoryId: null,
          title: task.title,
          notes: null,
          dueDate: task.dueDate,
          projectId: null,
          tagPaths: [],
        })),
        logTagPaths: [],
        entities: [],
        newCategory: null,
        categorySuggestion: null,
        choreTicks: [],
      };
      await store.repos.extraction.apply(tx, plan);
    }
  });

  const values = ({ sql, params }: Statement) => {
    const statement = raw.prepare(sql);
    statement.setReturnArrays(true);
    return statement.all(...(params as never[]));
  };
  const run = ({ sql, params }: Statement) => {
    raw.prepare(sql).run(...(params as never[]));
  };

  const rollback = () => {
    if (raw.isTransaction) raw.exec('ROLLBACK');
    return null;
  };
  const batch = ({ statements, query }: { statements: Statement[]; query: Statement | null }) => {
    try {
      for (const statement of statements) run(statement);
      return query ? values(query) : null;
    } catch (error) {
      rollback();
      throw error;
    }
  };
  /** src-tauri/src/commands/db.rs, over the made-up database. */
  const database: Record<string, (args: never) => unknown> = {
    db_open: () => ({ path: 'made-up.db' }),
    db_run: (args: Statement) => {
      run(args);
      return null;
    },
    db_values: values,
    db_batch: batch,
    db_rollback: rollback,
  };

  /** One native command, as src-tauri would answer it; null for the ones that only act. */
  function native(command: string, args: Record<string, unknown>): unknown {
    const handler = database[command];
    return handler ? handler(args as never) : (STUBS[command] ?? null);
  }

  return { store, native };
}

/** What the shell says about itself on a PC with nothing set up. */
const STUBS: Record<string, unknown> = {
  db_encryption_status: 'encrypted',
  lock_status: { configured: true, enabled: false, locked: false },
  lock_available: false,
  text_scale: 1,
  system_accent: null,
  main_material: false,
  dock_look: 'none',
  hotkey_status: { shortcut: 'Ctrl+Shift+Space', registered: true, error: null },
  snap_hotkey_status: { shortcut: 'Ctrl+Shift+V', registered: true, error: null },
  context_recent_apps: [],
  voice_devices: [],
  backup_list: [],
};
