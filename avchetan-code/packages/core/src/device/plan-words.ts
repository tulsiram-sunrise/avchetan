import { AppError, createLogger, type LocalDate } from '@avchetan/shared';
import { groundReply } from '../planner/ground';
import { interpretPlan } from '../planner/interpret';
import { type PlanRequest, planRequest } from '../planner/request';
import { askAnswersModel } from './answers-model';
import type { DeviceDeps } from './device-deps';

const log = createLogger('planner');

/**
 * The AI's reading of what was typed for a plan (docs/product/day-planner.md#5-what-the-ai-sees).
 * It sees only the words and today's date; tasks and routines are matched on this device, later.
 */
export async function readPlanWords(
  deps: DeviceDeps,
  words: string,
  today: LocalDate,
): Promise<PlanRequest> {
  const reply = await askAnswersModel(deps, {
    hub: () => deps.hub.plan({ input: words, today }),
    own: (models, llm) => interpretPlan({ words, today }, models, llm),
    needsModel: () =>
      new AppError(
        'plan_needs_model',
        `Reading your words needs a model in ${deps.words.modelsPlace}. You can add things one by one without one`,
      ),
  });
  const { kind, days, free, items } = reply;
  log.info('plan words read', { kind, days: days.length, items: items.length });
  if (items.length === 0 && free.length === 0) {
    const message = 'No thing to do and no free time in this. Try: free 10 to 6, report 2h, gym';
    throw new AppError('plan_nothing_found', message);
  }
  return planRequest(groundReply(reply, words, today), today);
}
