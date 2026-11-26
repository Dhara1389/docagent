import { ChatAnthropic } from '@langchain/anthropic';

export interface CreateAnthropicModelOptions {
  model: string;
  apiKey: string;
  temperature?: number;
}

export function createAnthropicModel(options: CreateAnthropicModelOptions): ChatAnthropic {
  return new ChatAnthropic({
    model: options.model,
    apiKey: options.apiKey,
    temperature: options.temperature ?? 0,
  });
}
