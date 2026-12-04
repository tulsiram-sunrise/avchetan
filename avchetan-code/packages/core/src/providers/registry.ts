import { type HttpFetch, LlmError, type SecretName, type SecretStore } from '@avchetan/shared';
import type { EmbeddingModel, LanguageModel } from 'ai';
import type { ProviderAdapter } from './adapter';
import { anthropicAdapter } from './adapters/anthropic';
import { googleAdapter } from './adapters/google';
import { groqAdapter } from './adapters/groq';
import { ollamaAdapter } from './adapters/ollama';
import { openAiAdapter } from './adapters/openai';
import { openAiCompatibleAdapter } from './adapters/openai-compatible';
import type { LlmProvider, ModelConfig } from './config';

export const PROVIDER_ADAPTERS: Record<LlmProvider, ProviderAdapter> = {
  google: googleAdapter,
  groq: groqAdapter,
  ollama: ollamaAdapter,
  openai: openAiAdapter,
  anthropic: anthropicAdapter,
  openai_compatible: openAiCompatibleAdapter,
};

export type ProviderDeps = {
  /** Platform fetch: through Rust on the PC (`src/native/http.ts`), `expo/fetch` or Node fetch. */
  fetch: HttpFetch;
  secrets: Pick<SecretStore, 'get'>;
};

export function apiKeySecretName(provider: LlmProvider): SecretName {
  return `provider:${provider}:apiKey`;
}

/**
 * The only factory for language models. Keys are read per call and go no further than the
 * provider client, so changing a key or provider in settings needs no restart.
 */
export async function createModel(
  config: ModelConfig,
  { fetch, secrets }: ProviderDeps,
): Promise<LanguageModel> {
  const adapter = PROVIDER_ADAPTERS[config.provider];
  if (!adapter.requiresApiKey) {
    const apiKey = adapter.optionalApiKey
      ? ((await secrets.get(apiKeySecretName(config.provider))) ?? '')
      : '';
    return adapter.createModel(config, { apiKey, fetch });
  }

  const apiKey = await secrets.get(apiKeySecretName(config.provider));
  if (!apiKey) {
    throw new LlmError('llm_auth', 'No API key is set for this provider', {
      details: { provider: config.provider },
    });
  }
  return adapter.createModel(config, { apiKey, fetch });
}

/** The embedding counterpart of `createModel`, for search by meaning. */
export async function createEmbeddingModel(
  config: ModelConfig,
  { fetch, secrets }: ProviderDeps,
): Promise<EmbeddingModel> {
  const adapter = PROVIDER_ADAPTERS[config.provider];
  if (!adapter.createEmbeddingModel) {
    throw new LlmError('llm_unavailable', 'This provider has no embedding models', {
      details: { provider: config.provider, reason: 'no_embeddings' },
    });
  }
  const apiKey =
    adapter.requiresApiKey || adapter.optionalApiKey
      ? await secrets.get(apiKeySecretName(config.provider))
      : '';
  if (apiKey === null && adapter.optionalApiKey) {
    return adapter.createEmbeddingModel(config, { apiKey: '', fetch });
  }
  if (apiKey === null) {
    throw new LlmError('llm_auth', 'No API key is set for this provider', {
      details: { provider: config.provider },
    });
  }
  return adapter.createEmbeddingModel(config, { apiKey, fetch });
}
