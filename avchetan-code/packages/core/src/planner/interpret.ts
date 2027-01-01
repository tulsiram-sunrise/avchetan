import { type LocalDate, type PlanReply, planReplySchema } from '@avchetan/shared';
import { generateStructured, type LlmDeps } from '../llm/generate-structured';
import * as prompt from '../prompts/plan.v1';
import type { ModelConfig } from '../providers/config';

/**
 * Asks the model to read what was typed for a plan (docs/product/day-planner.md#5-what-the-ai-sees).
 * Only the words, today's date and its weekday are sent: never tasks, routines or entries.
 */
export async function interpretPlan(
  request: { words: string; today: LocalDate },
  models: readonly ModelConfig[],
  llm: LlmDeps,
): Promise<PlanReply> {
  const { output } = await generateStructured(
    {
      purpose: 'analysis',
      models,
      schema: planReplySchema,
      system: prompt.SYSTEM,
      prompt: prompt.buildPrompt(request.words, request.today),
    },
    llm,
  );
  return output;
}
