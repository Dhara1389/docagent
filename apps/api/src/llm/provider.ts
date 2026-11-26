import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  ALLOWED_LLM_PROVIDERS,
  parseEnv,
  validateLlmConfig,
  type Env,
  type LlmConfig,
  type LlmProvider,
} from '../config/env.js';
import { createAnthropicModel } from './anthropic.js';
import { createGroqModel } from './groq.js';
import { createOpenAIModel } from './openai.js';

export interface GetChatModelOptions {
  temperature?: number;
}

export function resolveLlmConfig(source?: NodeJS.ProcessEnv | Partial<Env>): LlmConfig {
  const rawEnv = source ? { ...process.env, ...source } : process.env;
  const parsed = parseEnv(rawEnv);
  return validateLlmConfig(parsed);
}

export function getChatModel(
  options: GetChatModelOptions = {},
  envOverride?: NodeJS.ProcessEnv | Partial<Env>,
): BaseChatModel {
  const config = resolveLlmConfig(envOverride);

  switch (config.LLM_PROVIDER) {
    case 'groq': {
      if (!config.GROQ_API_KEY) {
        throw new Error('GROQ_API_KEY is required when LLM_PROVIDER is groq');
      }
      return createGroqModel({
        model: config.LLM_MODEL,
        apiKey: config.GROQ_API_KEY,
        temperature: options.temperature,
      });
    }
    case 'openai': {
      if (!config.OPENAI_API_KEY) {
        throw new Error('OPENAI_API_KEY is required when LLM_PROVIDER is openai');
      }
      return createOpenAIModel({
        model: config.LLM_MODEL,
        apiKey: config.OPENAI_API_KEY,
        temperature: options.temperature,
      });
    }
    case 'anthropic': {
      if (!config.ANTHROPIC_API_KEY) {
        throw new Error('ANTHROPIC_API_KEY is required when LLM_PROVIDER is anthropic');
      }
      return createAnthropicModel({
        model: config.LLM_MODEL,
        apiKey: config.ANTHROPIC_API_KEY,
        temperature: options.temperature,
      });
    }
    default: {
      const exhaustive: never = config.LLM_PROVIDER;
      throw new Error(
        `Unknown LLM_PROVIDER: "${String(exhaustive)}". Allowed values: ${ALLOWED_LLM_PROVIDERS.map((p: LlmProvider) => `'${p}'`).join(', ')}`,
      );
    }
  }
}
