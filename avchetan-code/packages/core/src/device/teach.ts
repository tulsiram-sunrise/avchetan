import { AppError, createLogger, LlmError, type TeachReply } from '@avchetan/shared';
import { loadAnalysisMode, loadAnalysisModel } from '../extraction/settings';
import { llmDepsFor } from '../llm/llm-deps';
import { PROVIDER_ADAPTERS } from '../providers/registry';
import { interpretTeach } from '../teach/interpret';
import type { DeviceDeps } from './device-deps';

const log = createLogger('teach');

const MAX_REASON = 200;

async function replyTo(deps: DeviceDeps, wish: string): Promise<TeachReply> {
  const { store, platform, hub, words } = deps;
  const offline = () =>
    new LlmError('llm_unavailable', `This ${words.device} is offline, so the AI can’t read this`);
  if ((await loadAnalysisMode(store)) === 'hub') {
    if (!platform.network.isOnline()) throw offline();
    return hub.teach({ input: wish });
  }
  const model = await loadAnalysisModel(store);
  if (!model) {
    const message = `Teaching in your own words needs a model in ${words.modelsPlace}. You can make it by hand without one`;
    throw new AppError('teach_needs_model', message);
  }
  if (!platform.network.isOnline() && !PROVIDER_ADAPTERS[model.provider].local) throw offline();
  return interpretTeach(wish, [model], llmDepsFor(store, platform));
}

/**
 * The AI's reading of a wish, from the hub's model when the hub answers this device's questions,
 * else this device's own (docs/product/teach-avchetan.md §3). Nothing is saved.
 */
export async function teach(deps: DeviceDeps, wish: string): Promise<TeachReply> {
  const reply = await replyTo(deps, wish);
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
