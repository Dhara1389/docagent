import { z } from 'zod';

/** Extracted normalized text for a single 1-based PDF page. */
export const PageTextSchema = z.object({
  page: z.number().int().min(1),
  text: z.string(),
});

/** Result of parsing a PDF document into ordered per-page text. */
export const ParsedDocumentSchema = z.object({
  pages: z.array(PageTextSchema),
  pageCount: z.number().int().min(0),
  charCount: z.number().int().min(0),
});
