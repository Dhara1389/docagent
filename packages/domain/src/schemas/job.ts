import { z } from 'zod';
import { FieldResultSchema } from './field-result.js';

export const JobStatusSchema = z.enum(['processing', 'needs_review', 'done', 'failed']);

export const IssueSchema = z.object({
  field: z.string(),
  message: z.string(),
});

export const ExtractionResultSchema = z.object({
  profileId: z.string().min(1),
  docType: z.string().optional(),
  language: z.string().optional(),
  fields: z.record(z.string(), FieldResultSchema),
  issues: z.array(IssueSchema).default([]),
  needsReview: z.array(z.string()).default([]),
});

export const JobSchema = z.object({
  id: z.string().min(1),
  tenantId: z.string().min(1).default('demo'),
  profileId: z.string().min(1),
  status: JobStatusSchema,
  result: ExtractionResultSchema.optional(),
  createdAt: z.string(),
});
