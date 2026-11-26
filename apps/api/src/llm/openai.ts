import { ChatOpenAI } from '@langchain/openai';

export interface CreateOpenAIModelOptions {
  model: string;
  apiKey: string;
  temperature?: number;
}

export function createOpenAIModel(options: CreateOpenAIModelOptions): ChatOpenAI {
  return new ChatOpenAI({
    model: options.model,
    apiKey: options.apiKey,
    temperature: options.temperature ?? 0,
  });
}
