import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

// Load the repo-root .env (src/config and dist/config are both four levels below the root).
const here = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(here, '../../../../.env'), quiet: true });

/** Treat an empty string (e.g. `LLM_MODEL=` in .env) as "not set". */
const blankToUndefined = (value: unknown): unknown => (value === '' ? undefined : value);

const optionalString = z.preprocess(blankToUndefined, z.string().optional());

const booleanFlag = (defaultValue: 'true' | 'false') =>
  z
    .preprocess(blankToUndefined, z.enum(['true', 'false']).default(defaultValue))
    .transform((value) => value === 'true');

export const ALLOWED_LLM_PROVIDERS = ['groq', 'openai', 'anthropic'] as const;
export type LlmProvider = (typeof ALLOWED_LLM_PROVIDERS)[number];

export const LlmProviderSchema = z.enum(ALLOWED_LLM_PROVIDERS, {
  message: `Invalid LLM_PROVIDER. Allowed values: ${ALLOWED_LLM_PROVIDERS.map((p) => `'${p}'`).join(', ')}`,
});

export const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  // Model-specific settings live here only. Phase 1 will require LLM_MODEL when a model is built.
  LLM_PROVIDER: z.preprocess(blankToUndefined, LlmProviderSchema.default('groq')),
  LLM_MODEL: optionalString,
  GROQ_API_KEY: optionalString,
  OPENAI_API_KEY: optionalString,
  ANTHROPIC_API_KEY: optionalString,

  DATABASE_URL: optionalString,
  CORS_ORIGIN: z.preprocess(blankToUndefined, z.string().default('http://localhost:5173')),

  MAX_PAGES: z.preprocess(blankToUndefined, z.coerce.number().int().min(1).default(10)),
  MAX_FILE_MB: z.preprocess(blankToUndefined, z.coerce.number().positive().default(5)),
  DELETE_AFTER_PROCESSING: booleanFlag('true'),
  OCR_ENABLED: booleanFlag('false'),

  API_KEYS: z.preprocess(
    blankToUndefined,
    z
      .string()
      .optional()
      .transform((value) =>
        (value ?? '')
          .split(',')
          .map((key) => key.trim())
          .filter((key) => key.length > 0),
      ),
  ),
});

export type Env = z.infer<typeof EnvSchema>;

export function parseEnv(source: NodeJS.ProcessEnv | Record<string, unknown>): Env {
  const result = EnvSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return result.data;
}

export const env: Env = parseEnv(process.env);

export const LlmConfigSchema = z
  .object({
    LLM_PROVIDER: z.preprocess(blankToUndefined, LlmProviderSchema.default('groq')),
    LLM_MODEL: z.preprocess(
      blankToUndefined,
      z
        .string({ message: 'LLM_MODEL is required and must be non-empty' })
        .trim()
        .min(1, 'LLM_MODEL is required and must be non-empty'),
    ),
    GROQ_API_KEY: optionalString,
    OPENAI_API_KEY: optionalString,
    ANTHROPIC_API_KEY: optionalString,
  })
  .superRefine((data, ctx) => {
    if (data.LLM_PROVIDER === 'groq') {
      if (!data.GROQ_API_KEY || data.GROQ_API_KEY.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GROQ_API_KEY'],
          message: 'GROQ_API_KEY is required when LLM_PROVIDER is groq',
        });
      }
    } else if (data.LLM_PROVIDER === 'openai') {
      if (!data.OPENAI_API_KEY || data.OPENAI_API_KEY.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OPENAI_API_KEY'],
          message: 'OPENAI_API_KEY is required when LLM_PROVIDER is openai',
        });
      }
    } else if (data.LLM_PROVIDER === 'anthropic') {
      if (!data.ANTHROPIC_API_KEY || data.ANTHROPIC_API_KEY.trim() === '') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['ANTHROPIC_API_KEY'],
          message: 'ANTHROPIC_API_KEY is required when LLM_PROVIDER is anthropic',
        });
      }
    }
  });

export type LlmConfig = z.infer<typeof LlmConfigSchema>;

export function validateLlmConfig(source: unknown): LlmConfig {
  const result = LlmConfigSchema.safeParse(source);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid LLM configuration: ${details}`);
  }
  return result.data;
}
