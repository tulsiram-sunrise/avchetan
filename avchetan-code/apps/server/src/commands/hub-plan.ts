import { interpretPlan, type LlmDeps, type ModelConfig } from '@avchetan/core';
import { createLogger } from '@avchetan/shared';
import type { HubPlanRequest, HubPlanResponse } from '@avchetan/sync/protocol';

const log = createLogger('planner');

/**
 * Reads what was typed for a day plan, with the hub's answers model
 * (docs/product/day-planner.md#5-what-the-ai-sees). It gets only the typed words and the
 * device's date, and saves nothing.
 */
export function createHubPlan(options: { model: ModelConfig; llm: LlmDeps }) {
  return async ({ input, today }: HubPlanRequest): Promise<HubPlanResponse> => {
    const reply = await interpretPlan({ words: input, today }, [options.model], options.llm);
    log.info('plan words read', { kind: reply.kind, items: reply.items.length });
    return reply;
  };
}
