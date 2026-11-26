import { describe, expect, it } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('parseEnv', () => {
  it('applies safe defaults from an empty environment', () => {
    const env = parseEnv({});
    expect(env.PORT).toBe(3000);
    expect(env.LLM_PROVIDER).toBe('groq');
    expect(env.MAX_PAGES).toBe(10);
    expect(env.MAX_FILE_MB).toBe(5);
    expect(env.DELETE_AFTER_PROCESSING).toBe(true);
    expect(env.OCR_ENABLED).toBe(false);
    expect(env.API_KEYS).toEqual([]);
    expect(env.LLM_MODEL).toBeUndefined();
  });

  it('treats blank values as unset and parses flags and key lists', () => {
    const env = parseEnv({
      LLM_MODEL: '',
      DELETE_AFTER_PROCESSING: 'false',
      OCR_ENABLED: 'true',
      API_KEYS: 'a, b ,,c',
      PORT: '4100',
    });
    expect(env.LLM_MODEL).toBeUndefined();
    expect(env.DELETE_AFTER_PROCESSING).toBe(false);
    expect(env.OCR_ENABLED).toBe(true);
    expect(env.API_KEYS).toEqual(['a', 'b', 'c']);
    expect(env.PORT).toBe(4100);
  });

  it('fails fast on invalid values', () => {
    expect(() => parseEnv({ LLM_PROVIDER: 'nope' })).toThrow(/Invalid environment configuration/);
    expect(() => parseEnv({ PORT: 'abc' })).toThrow(/PORT/);
  });
});
