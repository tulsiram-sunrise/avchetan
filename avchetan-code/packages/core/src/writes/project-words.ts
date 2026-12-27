import type { ClientStore, Tx } from '@avchetan/db/sqlite';
import { localDateSchema, ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import {
  checkRecognitionWords,
  MAX_RECOGNITION_WORD,
  parseRecognitionWords,
  planRecognitionWords,
  recognitionWordsOf,
} from '../context/recognition-words';
import { BROWSER_LINKED_SETTING } from '../screen-time/browser-suggestions';
import { action } from './define';

/**
 * Saves a project's words as they now stand: a new word becomes an any-app rule, a dropped one is
 * deleted, a listed one turned off under Settings → Rules is turned on again. A word another
 * project has is refused, since two projects sharing it would give neither.
 */
async function saveWords(store: ClientStore, tx: Tx, projectId: string, typed: string[]) {
  const words = parseRecognitionWords(typed.join('\n'));
  checkRecognitionWords(words);
  const rules = await store.repos.contextRules.list(tx);
  const plan = planRecognitionWords(rules, projectId, words);
  if (plan.taken) {
    const owner = await store.repos.projects.getById(tx, plan.taken.projectId);
    throw new ValidationError(
      'duplicate_name',
      `"${plan.taken.word}" already recognises ${owner?.name ?? 'another project'}`,
    );
  }
  for (const id of plan.removeIds) await store.repos.contextRules.remove(tx, id);
  for (const id of plan.enableIds) await store.repos.contextRules.setEnabled(tx, id, true);
  for (const word of plan.add) {
    await store.repos.contextRules.create(tx, {
      appPattern: '*',
      titlePattern: word,
      projectId,
      tagPaths: [],
      enabled: true,
    });
  }
  return plan;
}

/** A project's **Recognised by** words (docs/product/screen-time-projects.md §2 and §5). */
export const PROJECT_WORD_ACTIONS = {
  'project.setRecognitionWords': action(
    z.object({
      projectId: z.uuid(),
      words: z
        .array(
          z
            .string()
            .trim()
            .max(MAX_RECOGNITION_WORD * 2),
        )
        .max(50),
    }),
    ({ store }, { projectId, words }) =>
      store.write((tx) => saveWords(store, tx, projectId, words)),
  ),
  /**
   * **Assign to project → Only "client-site"**: the name becomes one of the project's words, so
   * it gives the project in every app from now on.
   */
  'screen.assignName': action(
    z.object({ contextName: z.string().trim().min(1).max(60), projectId: z.uuid() }),
    ({ store }, { contextName, projectId }) =>
      store.write(async (tx) => {
        const rules = await store.repos.contextRules.list(tx);
        const words = recognitionWordsOf(rules, projectId);
        return saveWords(store, tx, projectId, [...words, contextName]);
      }),
  ),
  /**
   * A browser suggestion's **Link** (screen-time-goals.md §3): the word recognises the project from
   * now on. The hours until now stay as they are, and stop asking.
   */
  'screen.linkBrowserWord': action(
    z.object({
      word: z.string().trim().min(1).max(MAX_RECOGNITION_WORD),
      projectId: z.uuid(),
      today: localDateSchema,
      currentHour: z.int().min(0).max(23),
    }),
    ({ store }, { word, projectId, today, currentHour }) =>
      store.write(async (tx) => {
        const rules = await store.repos.contextRules.list(tx);
        const plan = await saveWords(store, tx, projectId, [
          ...recognitionWordsOf(rules, projectId),
          word,
        ]);
        const linked = { loggedDate: today, hour: currentHour };
        await BROWSER_LINKED_SETTING.save(tx, linked, store.clock.now());
        return plan;
      }),
  ),
};
