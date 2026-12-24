import {
  createEmbeddingModel,
  type EmbeddingModel,
  embedTexts,
  type LlmDeps,
} from '@avchetan/core';
import { embeddingModelId } from '../embeddings/embedder';
import type { ServerEnv } from '../env';
import {
  analysisModelFromEnv,
  embeddingModelFromEnv,
  extractionModelsFromEnv,
  llmFromEnv,
  secretsFromEnv,
} from '../from-env';

/** What the hub's models can do, from env: each part is null or empty when it has no model. */
export function serverModelsFromEnv(env: ServerEnv) {
  const embedding = embeddingModelFromEnv(env);
  const resolveEmbedding = embedding
    ? (): Promise<EmbeddingModel> =>
        createEmbeddingModel(embedding, { fetch: globalThis.fetch, secrets: secretsFromEnv(env) })
    : null;
  const search =
    embedding && resolveEmbedding
      ? {
          model: embeddingModelId(embedding),
          embed: async (text: string) => {
            const [vector] = await embedTexts(await resolveEmbedding(), [text]);
            return vector as number[];
          },
        }
      : null;
  const analysis = analysisModelFromEnv(env);
  const organizing = env.FALLBACK_EXTRACTION_ENABLED ? extractionModelsFromEnv(env) : [];
  /** The models the Setup check asks about, one per job. */
  const checked = [
    ...organizing.slice(0, 1).map((config) => ({ job: 'organizing' as const, config })),
    ...(analysis ? [{ job: 'answers' as const, config: analysis }] : []),
    ...(embedding ? [{ job: 'search' as const, config: embedding }] : []),
  ];
  const llm: LlmDeps = llmFromEnv(env);
  return { embedding, resolveEmbedding, search, analysis, organizing, checked, llm };
}

export type ServerModels = ReturnType<typeof serverModelsFromEnv>;
