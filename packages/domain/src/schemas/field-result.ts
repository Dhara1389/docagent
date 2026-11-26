import { z } from 'zod';

export const EvidenceSchema = z.object({
  page: z.number().int().min(1),
  quote: z.string(),
});

/** Every extracted field carries a value, a confidence from 0 to 1, and evidence. */
export const FieldResultSchema = z.object({
  value: z.unknown(),
  confidence: z.number().min(0).max(1),
  evidence: EvidenceSchema.optional(),
});
