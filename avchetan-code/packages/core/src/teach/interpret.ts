import { type TeachReply, teachReplySchema } from '@avchetan/shared';
import { generateStructured, type LlmDeps } from '../llm/generate-structured';
import * as prompt from '../prompts/teach.v1';
import type { ModelConfig } from '../providers/config';

/**
 * Asks the model to turn a wish into a recipe (docs/product/teach-avchetan.md §3). Only the wish
 * is sent, with what the app can do: never entries, tasks, category names or project names.
 */
export async function interpretTeach(
  wish: string,
  models: readonly ModelConfig[],
  llm: LlmDeps,
): Promise<TeachReply> {
  const { output } = await generateStructured(
    {
      purpose: 'analysis',
      models,
      schema: teachReplySchema,
      system: prompt.SYSTEM,
      prompt: prompt.buildPrompt(wish),
    },
    llm,
  );
  return output;
}
