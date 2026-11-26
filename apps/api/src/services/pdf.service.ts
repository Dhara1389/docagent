import { ParsedDocumentSchema, type PageText, type ParsedDocument } from '@docagent/domain';
import {
  getDocument,
  InvalidPDFException,
  PasswordException,
  VerbosityLevel,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { TextContent, TextItem } from 'pdfjs-dist/types/src/display/api.js';
import { env } from '../config/env.js';
import { logger } from '../config/logger.js';
import {
  encryptedPdfError,
  fileTooLargeError,
  isPdfParseError,
  notAPdfError,
  noTextFoundError,
  parseFailedError,
  tooManyPagesError,
  type PdfParseError,
} from './pdf.errors.js';

const PDF_MAGIC_BYTES = Buffer.from('%PDF', 'ascii');
const BYTES_PER_MB = 1024 * 1024;
const LINE_BREAK_Y_TOLERANCE = 2;
const WORD_GAP_X_TOLERANCE = 1.5;

export interface ParsePdfLimits {
  maxPages?: number;
  maxFileMb?: number;
}

function hasPdfMagicBytes(buffer: Buffer): boolean {
  return (
    buffer.byteLength >= PDF_MAGIC_BYTES.byteLength && buffer.subarray(0, 4).equals(PDF_MAGIC_BYTES)
  );
}

function isTextItem(item: TextContent['items'][number]): item is TextItem {
  return 'str' in item;
}

/** Normalize extracted PDF text: strip null bytes, collapse repeated spaces, preserve line breaks. */
export function normalizePdfText(raw: string): string {
  return raw
    .replace(/\0/g, '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function extractPageText(content: TextContent): string {
  const chunks: string[] = [];
  let hasPrevOnLine = false;
  let prevY = 0;
  let prevEndX = 0;
  let prevEndedWithSpace = false;

  for (const item of content.items) {
    if (!isTextItem(item)) {
      continue;
    }

    const text = item.str;
    const x = Number(item.transform[4] ?? 0);
    const y = Number(item.transform[5] ?? 0);
    const width = Number(item.width ?? 0);

    if (text.length === 0) {
      if (item.hasEOL) {
        chunks.push('\n');
        hasPrevOnLine = false;
      }
      continue;
    }

    if (hasPrevOnLine) {
      if (Math.abs(y - prevY) > LINE_BREAK_Y_TOLERANCE) {
        chunks.push('\n');
      } else if (!prevEndedWithSpace && !/^\s/.test(text) && x - prevEndX > WORD_GAP_X_TOLERANCE) {
        chunks.push(' ');
      }
    }

    chunks.push(text);

    if (item.hasEOL) {
      chunks.push('\n');
      hasPrevOnLine = false;
    } else {
      hasPrevOnLine = true;
      prevY = y;
      prevEndX = x + width;
      prevEndedWithSpace = /\s$/.test(text);
    }
  }

  return normalizePdfText(chunks.join(''));
}

function toPdfParseError(error: unknown): PdfParseError {
  if (isPdfParseError(error)) {
    return error;
  }

  if (
    error instanceof PasswordException ||
    (error instanceof Error && error.name === 'PasswordException')
  ) {
    return encryptedPdfError(error);
  }

  if (
    error instanceof InvalidPDFException ||
    (error instanceof Error && error.name === 'InvalidPDFException')
  ) {
    return parseFailedError(error);
  }

  if (error instanceof Error && /password|encrypt/i.test(error.message)) {
    return encryptedPdfError(error);
  }

  return parseFailedError(error);
}

/**
 * Extract normalized per-page text from an in-memory PDF buffer.
 * Stateless and concurrency-safe: each invocation owns its own data copy and destroys its PDF handle.
 */
export async function parsePdf(
  buffer: Buffer,
  limits: ParsePdfLimits = {},
): Promise<ParsedDocument> {
  const byteSize = buffer.byteLength;
  const maxFileMb = limits.maxFileMb ?? env.MAX_FILE_MB;
  const maxPages = limits.maxPages ?? env.MAX_PAGES;
  const maxFileBytes = maxFileMb * BYTES_PER_MB;

  try {
    if (byteSize > maxFileBytes) {
      throw fileTooLargeError(maxFileMb);
    }

    if (!hasPdfMagicBytes(buffer)) {
      throw notAPdfError();
    }

    // Copy into an independent Uint8Array so PDF.js worker transfers cannot detach the caller's Buffer.
    const data = new Uint8Array(buffer);
    const loadingTask = getDocument({
      data,
      verbosity: VerbosityLevel.ERRORS,
      useSystemFonts: false,
      disableFontFace: true,
    });

    let doc: PDFDocumentProxy | null = null;
    try {
      doc = await loadingTask.promise;

      const pageCount = doc.numPages;
      if (pageCount > maxPages) {
        throw tooManyPagesError(pageCount, maxPages);
      }

      const pages: PageText[] = [];
      let charCount = 0;

      for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
        if (pageNumber > maxPages) {
          throw tooManyPagesError(pageCount, maxPages);
        }

        const page = await doc.getPage(pageNumber);
        try {
          const textContent = await page.getTextContent();
          const text = extractPageText(textContent);
          pages.push({ page: pageNumber, text });
          charCount += text.length;
        } finally {
          page.cleanup();
        }
      }

      if (charCount === 0) {
        throw noTextFoundError();
      }

      const result = ParsedDocumentSchema.parse({
        pages,
        pageCount,
        charCount,
      });

      logger.info({ byteSize, pageCount: result.pageCount }, 'PDF parsed');
      return result;
    } finally {
      if (doc) {
        await doc.cleanup().catch(() => undefined);
      }
      await loadingTask.destroy().catch(() => undefined);
    }
  } catch (error) {
    const pdfError = toPdfParseError(error);
    logger.warn({ byteSize, errorCode: pdfError.code }, 'PDF parse failed');
    throw pdfError;
  }
}
