export const PDF_ERROR_CODES = [
  'NOT_A_PDF',
  'FILE_TOO_LARGE',
  'TOO_MANY_PAGES',
  'ENCRYPTED_PDF',
  'NO_TEXT_FOUND',
  'PARSE_FAILED',
] as const;

export type PdfErrorCode = (typeof PDF_ERROR_CODES)[number];

/** Typed, user-safe error thrown during PDF validation or text extraction. */
export class PdfParseError extends Error {
  readonly code: PdfErrorCode;
  readonly statusCode: number;

  constructor(code: PdfErrorCode, message: string, statusCode: number, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PdfParseError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function isPdfParseError(error: unknown): error is PdfParseError {
  return error instanceof PdfParseError;
}

export function notAPdfError(): PdfParseError {
  return new PdfParseError(
    'NOT_A_PDF',
    'The uploaded file is not a valid PDF document (missing %PDF header).',
    400,
  );
}

export function fileTooLargeError(maxFileMb: number): PdfParseError {
  return new PdfParseError(
    'FILE_TOO_LARGE',
    `PDF file exceeds the maximum allowed size of ${maxFileMb} MB.`,
    413,
  );
}

export function tooManyPagesError(pageCount: number, maxPages: number): PdfParseError {
  return new PdfParseError(
    'TOO_MANY_PAGES',
    `PDF has ${pageCount} pages, which exceeds the maximum allowed ${maxPages} pages.`,
    422,
  );
}

export function encryptedPdfError(cause?: unknown): PdfParseError {
  return new PdfParseError(
    'ENCRYPTED_PDF',
    'The PDF is password-protected or encrypted. Please upload an unlocked PDF.',
    422,
    cause !== undefined ? { cause } : undefined,
  );
}

export function noTextFoundError(): PdfParseError {
  return new PdfParseError(
    'NO_TEXT_FOUND',
    'No extractable text was found in this PDF. It appears to be scanned or image-only, and OCR is not enabled in this version.',
    422,
  );
}

export function parseFailedError(cause?: unknown): PdfParseError {
  return new PdfParseError(
    'PARSE_FAILED',
    'Unable to read the PDF document. The file may be corrupted or unsupported.',
    400,
    cause !== undefined ? { cause } : undefined,
  );
}
