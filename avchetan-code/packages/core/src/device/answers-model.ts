import { type AppError, LlmError } from '@avchetan/shared';
import { loadAnalysisMode, loadAnalysisModel } from '../extraction/settings';
import type { LlmDeps } from '../llm/generate-structured';
import { llmDepsFor } from '../llm/llm-deps';
import type { ModelConfig } from '../providers/config';
import { PROVIDER_ADAPTERS } from '../providers/registry';
import type { DeviceDeps } from './device-deps';

/**
 * Has typed words read by the model for answers: the hub's when the hub answers this device's
 * questions, else this device's own.
 */
export async function askAnswersModel<T>(
  { store, platform, words }: DeviceDeps,
  ask: {
    hub: () => Promise<T>;
    own: (models: readonly ModelConfig[], llm: LlmDeps) => Promise<T>;
    needsModel: () => AppError;
  },
): Promise<T> {
  const offline = () =>
    new LlmError('llm_unavailable', `This ${words.device} is offline, so the AI can’t read this`);
  if ((await loadAnalysisMode(store)) === 'hub') {
    if (!platform.network.isOnline()) throw offline();
    return ask.hub();
  }
  const model = await loadAnalysisModel(store);
  if (!model) throw ask.needsModel();
  if (!platform.network.isOnline() && !PROVIDER_ADAPTERS[model.provider].local) throw offline();
  return ask.own([model], llmDepsFor(store, platform));
}
