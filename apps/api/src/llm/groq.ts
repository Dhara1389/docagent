import { ChatGroq } from '@langchain/groq';

export interface CreateGroqModelOptions {
  model: string;
  apiKey: string;
  temperature?: number;
}

export function createGroqModel(options: CreateGroqModelOptions): ChatGroq {
  return new ChatGroq({
    model: options.model,
    apiKey: options.apiKey,
    temperature: options.temperature ?? 0,
  });
}
