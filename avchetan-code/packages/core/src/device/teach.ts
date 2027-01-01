import { AppError, createLogger, type TeachReply } from '@avchetan/shared';
import { interpretTeach } from '../teach/interpret';
import { askAnswersModel } from './answers-model';
import type { DeviceDeps } from './device-deps';

const log = createLogger('teach');

const MAX_REASON = 200;

/**
 * The AI's reading of a wish, from the hub's model when the hub answers this device's questions,
 * else this device's own (docs/product/teach-avchetan.md §3). Nothing is saved.
 */
export async function teach(deps: DeviceDeps, wish: string): Promise<TeachReply> {
  const reply = await askAnswersModel(deps, {
    hub: () => deps.hub.teach({ input: wish }),
    own: (models, llm) => interpretTeach(wish, models, llm),
    needsModel: () =>
      new AppError(
        'teach_needs_model',
        `Teaching in your own words needs a model in ${deps.words.modelsPlace}. You can make it by hand without one`,
      ),
  });
  log.info('wish read', { kind: reply.kind, steps: reply.steps.length });
  if (reply.kind === 'none') {
    const reason = reply.reason
      .trim()
      .replace(/[.!]+$/, '')
      .slice(0, MAX_REASON);
    throw new AppError('teach_not_possible', reason || 'Avchetan can’t do this with its steps');
  }
  return reply;
}
