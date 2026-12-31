import {
  type CaptureInput,
  type ClientStore,
  type RawLog,
  SHORTCUT_MODEL_PREFIX,
  type Tx,
} from '@avchetan/db/sqlite';
import { createLogger, localDate, toAppError } from '@avchetan/shared';
import { isAtOrUnder } from '../commands/capture-mode';
import { ruleMatchesOf, ruleOutcome } from '../context/rules';
import { emptyPlan } from '../extraction/plan';
import { loadShortcuts, matchShortcut, readShortcutText } from './match';

const log = createLogger('shortcuts');

/**
 * Saves an entry from the capture box. One that is a shortcut gets its activity in the same local
 * transaction, through the code that applies an AI answer, so no model reads it and it works
 * offline (docs/product/teach-avchetan.md §2, ADR-0044).
 */
export async function captureEntry(store: ClientStore, input: CaptureInput): Promise<RawLog> {
  if (readShortcutText(input.content)) {
    try {
      const saved = await store.write((tx) => captureShortcut(store, tx, input));
      if (saved) return saved;
    } catch (thrown) {
      // Nothing was written. The words matter more than the shortcut: save them for the AI.
      log.warn('shortcut failed, saving a normal entry', { code: toAppError(thrown).code });
    }
  }
  return store.write((tx) => store.repos.rawLogs.capture(tx, input));
}

async function captureShortcut(
  store: ClientStore,
  tx: Tx,
  input: CaptureInput,
): Promise<RawLog | null> {
  const { repos, queries } = store;
  const match = matchShortcut(input.content, await loadShortcuts(store, tx));
  if (!match) return null;
  const { shortcut, metrics } = match;
  const { title, tagPaths } = shortcut.body;

  // The shortcut's tags are the user's own, so a private one makes the entry private.
  const isPrivate = await hasPrivateTag(store, tx, tagPaths);
  const rawLog = await repos.rawLogs.capture(tx, {
    ...input,
    ...(isPrivate ? { privacy: 'local_only' as const } : {}),
  });
  await repos.extraction.apply(tx, {
    ...emptyPlan(rawLog.id),
    status: 'processed',
    model: `${SHORTCUT_MODEL_PREFIX}${shortcut.id}`,
    activities: [
      {
        categoryId: shortcut.category.id,
        title,
        notes: null,
        metrics,
        loggedDate: localDate(rawLog.capturedAt, rawLog.capturedTz),
        projectId: shortcut.project?.id ?? (await ruleProject(store, tx, rawLog)),
        tagPaths,
      },
    ],
  });
  const [saved] = await queries.logsById(tx, [rawLog.id], { includePrivate: true });
  return saved ?? rawLog;
}

async function hasPrivateTag(store: ClientStore, tx: Tx, paths: readonly string[]) {
  if (paths.length === 0) return false;
  const roots = await store.repos.tags.privatePaths(tx);
  for (const path of roots.length > 0 ? paths : []) {
    // A merged tag counts as the one it was merged into, as at capture.
    const tag = await store.repos.tags.ensurePath(tx, path);
    if (roots.some((root) => isAtOrUnder(tag.path, root))) return true;
  }
  return false;
}

/** The project the window's rules give, as for an entry the AI organizes (window-context.md). */
async function ruleProject(store: ClientStore, tx: Tx, rawLog: RawLog): Promise<string | null> {
  const { projectId } = ruleOutcome(ruleMatchesOf(rawLog.context));
  if (!projectId) return null;
  const active = await store.repos.projects.listActive(tx);
  return active.some(({ id }) => id === projectId) ? projectId : null;
}
