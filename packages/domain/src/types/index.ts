import type { z } from 'zod';
import type {
  EvidenceSchema,
  ExtractionResultSchema,
  FieldDefinitionSchema,
  FieldResultSchema,
  FieldTypeSchema,
  IssueSchema,
  JobSchema,
  JobStatusSchema,
  PageTextSchema,
  ParsedDocumentSchema,
  ProfileSchema,
  ProfileSummarySchema,
} from '../schemas/index.js';

export type FieldType = z.infer<typeof FieldTypeSchema>;
export type FieldDefinition = z.infer<typeof FieldDefinitionSchema>;
export type Profile = z.infer<typeof ProfileSchema>;
export type ProfileSummary = z.infer<typeof ProfileSummarySchema>;
export type Evidence = z.infer<typeof EvidenceSchema>;
export type FieldResult = z.infer<typeof FieldResultSchema>;
export type JobStatus = z.infer<typeof JobStatusSchema>;
export type Issue = z.infer<typeof IssueSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;
export type Job = z.infer<typeof JobSchema>;
export type PageText = z.infer<typeof PageTextSchema>;
export type ParsedDocument = z.infer<typeof ParsedDocumentSchema>;
