import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@langchain/groq', () => {
  class ChatGroq {
    readonly provider = 'groq';
    constructor(public options: { model: string; apiKey: string; temperature?: number }) {}
  }
  return { ChatGroq };
});

vi.mock('@langchain/openai', () => {
  class ChatOpenAI {
    readonly provider = 'openai';
    constructor(public options: { model: string; apiKey: string; temperature?: number }) {}
  }
  return { ChatOpenAI };
});

vi.mock('@langchain/anthropic', () => {
  class ChatAnthropic {
    readonly provider = 'anthropic';
    constructor(public options: { model: string; apiKey: string; temperature?: number }) {}
  }
  return { ChatAnthropic };
});

import { getChatModel } from '../src/llm/provider.js';

interface MockChatModel {
  provider: string;
  options: { model: string; apiKey: string; temperature?: number };
}

describe('LLM provider layer', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterAll(() => {
    process.env = originalEnv;
  });

  describe('returns the right model type per provider', () => {
    it('returns a Groq model when LLM_PROVIDER is groq', () => {
      process.env.LLM_PROVIDER = 'groq';
      process.env.LLM_MODEL = 'llama-3.3-70b-versatile';
      process.env.GROQ_API_KEY = 'mock-groq-key';

      const model = getChatModel() as unknown as MockChatModel;
      expect(model.provider).toBe('groq');
      expect(model.options.model).toBe('llama-3.3-70b-versatile');
      expect(model.options.apiKey).toBe('mock-groq-key');
    });

    it('returns an OpenAI model when LLM_PROVIDER is openai', () => {
      process.env.LLM_PROVIDER = 'openai';
      process.env.LLM_MODEL = 'gpt-4o';
      process.env.OPENAI_API_KEY = 'mock-openai-key';

      const model = getChatModel() as unknown as MockChatModel;
      expect(model.provider).toBe('openai');
      expect(model.options.model).toBe('gpt-4o');
      expect(model.options.apiKey).toBe('mock-openai-key');
    });

    it('returns an Anthropic model when LLM_PROVIDER is anthropic', () => {
      process.env.LLM_PROVIDER = 'anthropic';
      process.env.LLM_MODEL = 'claude-3-5-sonnet-20241022';
      process.env.ANTHROPIC_API_KEY = 'mock-anthropic-key';

      const model = getChatModel() as unknown as MockChatModel;
      expect(model.provider).toBe('anthropic');
      expect(model.options.model).toBe('claude-3-5-sonnet-20241022');
      expect(model.options.apiKey).toBe('mock-anthropic-key');
    });
  });

  describe('unknown provider throws', () => {
    it('throws listing allowed providers when LLM_PROVIDER is invalid', () => {
      process.env.LLM_PROVIDER = 'unsupported-provider';
      process.env.LLM_MODEL = 'test-model';
      process.env.GROQ_API_KEY = 'mock-key';

      expect(() => getChatModel()).toThrow(/groq.*openai.*anthropic/i);
    });
  });

  describe('missing model throws', () => {
    it('throws when LLM_MODEL is not set', () => {
      process.env.LLM_PROVIDER = 'groq';
      delete process.env.LLM_MODEL;
      process.env.GROQ_API_KEY = 'mock-key';

      expect(() => getChatModel()).toThrow(/LLM_MODEL/);
    });

    it('throws when LLM_MODEL is blank', () => {
      process.env.LLM_PROVIDER = 'groq';
      process.env.LLM_MODEL = '   ';
      process.env.GROQ_API_KEY = 'mock-key';

      expect(() => getChatModel()).toThrow(/LLM_MODEL/);
    });
  });

  describe('missing key for the selected provider throws', () => {
    it('throws naming GROQ_API_KEY when groq is selected without key', () => {
      process.env.LLM_PROVIDER = 'groq';
      process.env.LLM_MODEL = 'test-model';
      delete process.env.GROQ_API_KEY;

      expect(() => getChatModel()).toThrow(/GROQ_API_KEY/);
    });

    it('throws naming OPENAI_API_KEY when openai is selected without key', () => {
      process.env.LLM_PROVIDER = 'openai';
      process.env.LLM_MODEL = 'test-model';
      delete process.env.OPENAI_API_KEY;

      expect(() => getChatModel()).toThrow(/OPENAI_API_KEY/);
    });

    it('throws naming ANTHROPIC_API_KEY when anthropic is selected without key', () => {
      process.env.LLM_PROVIDER = 'anthropic';
      process.env.LLM_MODEL = 'test-model';
      delete process.env.ANTHROPIC_API_KEY;

      expect(() => getChatModel()).toThrow(/ANTHROPIC_API_KEY/);
    });

    it('does not require keys for unselected providers', () => {
      process.env.LLM_PROVIDER = 'groq';
      process.env.LLM_MODEL = 'test-model';
      process.env.GROQ_API_KEY = 'mock-groq-key';
      delete process.env.OPENAI_API_KEY;
      delete process.env.ANTHROPIC_API_KEY;

      const model = getChatModel() as unknown as MockChatModel;
      expect(model.provider).toBe('groq');
    });
  });

  describe('switching provider needs only env changes', () => {
    it('switches between groq, openai, and anthropic solely via environment variables', () => {
      // 1. Groq
      process.env.LLM_PROVIDER = 'groq';
      process.env.LLM_MODEL = 'groq-model-1';
      process.env.GROQ_API_KEY = 'g-key';
      const groqModel = getChatModel() as unknown as MockChatModel;
      expect(groqModel.provider).toBe('groq');
      expect(groqModel.options.model).toBe('groq-model-1');

      // 2. Switch to OpenAI
      process.env.LLM_PROVIDER = 'openai';
      process.env.LLM_MODEL = 'gpt-4o-mini';
      process.env.OPENAI_API_KEY = 'o-key';
      const openaiModel = getChatModel() as unknown as MockChatModel;
      expect(openaiModel.provider).toBe('openai');
      expect(openaiModel.options.model).toBe('gpt-4o-mini');

      // 3. Switch to Anthropic
      process.env.LLM_PROVIDER = 'anthropic';
      process.env.LLM_MODEL = 'claude-3-haiku-20240307';
      process.env.ANTHROPIC_API_KEY = 'a-key';
      const anthropicModel = getChatModel() as unknown as MockChatModel;
      expect(anthropicModel.provider).toBe('anthropic');
      expect(anthropicModel.options.model).toBe('claude-3-haiku-20240307');
    });
  });
});
