import { ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import {
  checkRecognitionWords,
  MAX_RECOGNITION_WORD,
  parseRecognitionWords,
  planRecognitionWords,
} from '../context/recognition-words';
import { action } from './define';

/** A project's **Recognised by** words (docs/product/screen-time-projects.md §2). */
export const PROJECT_WORD_ACTIONS = {
  /**
   * Saves the list as it now stands: a new word becomes an any-app rule, a dropped one is
   * deleted, a listed one turned off under Settings → Rules is turned on again. A word another
   * project has is refused, since two projects sharing it would give neither.
   */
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
    ({ store }, { projectId, words: typed }) =>
      store.write(async (tx) => {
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
      }),
  ),
};
