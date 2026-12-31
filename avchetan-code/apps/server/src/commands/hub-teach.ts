import { interpretTeach, type LlmDeps, type ModelConfig } from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import type { HubTeachRequest, HubTeachResponse } from '@avchetan/sync/protocol';

const log = createLogger('teach');

/**
 * Turns a wish into a recipe for the person to check, with the hub's answers model
 * (docs/product/teach-avchetan.md §3). It gets only the typed words and saves nothing.
 */
export function createHubTeach(options: { model: ModelConfig; llm: LlmDeps }) {
  return async ({ input }: HubTeachRequest): Promise<HubTeachResponse> => {
    const reply = await interpretTeach(input, [options.model], options.llm);
    log.info('wish read', { kind: reply.kind, steps: reply.steps.length });
    return reply;
  };
}
