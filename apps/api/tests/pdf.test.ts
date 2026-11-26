import { PDFDocument, StandardFonts } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { env } from '../src/config/env.js';
import { logger } from '../src/config/logger.js';
import { PdfParseError } from '../src/services/pdf.errors.js';
import { normalizePdfText, parsePdf } from '../src/services/pdf.service.js';

async function buildTextPdf(pageContents: string[]): Promise<Buffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (const text of pageContents) {
    const page = doc.addPage([600, 800]);
    if (text.length > 0) {
      const lines = text.split('\n');
      let y = 740;
      for (const line of lines) {
        page.drawText(line, { x: 50, y, size: 12, font });
        y -= 18;
      }
    }
  }

  const bytes = await doc.save();
  return Buffer.from(bytes);
}

async function expectPdfError(
  promise: Promise<unknown>,
  expectedCode: string,
): Promise<PdfParseError> {
  try {
    await promise;
    throw new Error(`Expected PdfParseError with code ${expectedCode}, but resolved`);
  } catch (error) {
    expect(error).toBeInstanceOf(PdfParseError);
    const pdfError = error as PdfParseError;
    expect(pdfError.code).toBe(expectedCode);
    return pdfError;
  }
}

describe('normalizePdfText', () => {
  it('strips null bytes, collapses repeated spaces, keeps line breaks, and trims', () => {
    const input = '  Hello\0   world \r\n  Second   line\t\there  \n\n\n  Third  ';
    expect(normalizePdfText(input)).toBe('Hello world\nSecond line here\n\nThird');
  });
});

describe('parsePdf', () => {
  it('extracts text and 1-based page number from a 1-page text PDF', async () => {
    const buffer = await buildTextPdf(['Invoice #1042\nTotal: 125.50 USD']);
    const result = await parsePdf(buffer);

    expect(result.pageCount).toBe(1);
    expect(result.pages).toHaveLength(1);
    expect(result.pages[0]?.page).toBe(1);
    expect(result.pages[0]?.text).toContain('Invoice #1042');
    expect(result.pages[0]?.text).toContain('Total: 125.50 USD');
    expect(result.charCount).toBe(result.pages[0]?.text.length);
  });

  it('extracts 3 pages in order from a 3-page PDF', async () => {
    const buffer = await buildTextPdf(['Page One Alpha', 'Page Two Beta', 'Page Three Gamma']);

    const result = await parsePdf(buffer);

    expect(result.pageCount).toBe(3);
    expect(result.pages.map((p) => p.page)).toEqual([1, 2, 3]);
    expect(result.pages[0]?.text).toContain('Page One Alpha');
    expect(result.pages[1]?.text).toContain('Page Two Beta');
    expect(result.pages[2]?.text).toContain('Page Three Gamma');
    expect(result.charCount).toBe(result.pages.reduce((sum, page) => sum + page.text.length, 0));
  });

  it('throws NO_TEXT_FOUND for a PDF with only blank pages', async () => {
    const buffer = await buildTextPdf(['', '']);
    const error = await expectPdfError(parsePdf(buffer), 'NO_TEXT_FOUND');
    expect(error.message).toMatch(/OCR is not enabled/i);
  });

  it('throws NOT_A_PDF for a non-PDF buffer even if renamed', async () => {
    const buffer = Buffer.from('Plain text pretending to be a PDF', 'utf8');
    await expectPdfError(parsePdf(buffer), 'NOT_A_PDF');
  });

  it('throws FILE_TOO_LARGE when buffer exceeds MAX_FILE_MB', async () => {
    const oversizedBytes = env.MAX_FILE_MB * 1024 * 1024 + 1;
    const buffer = Buffer.alloc(oversizedBytes);
    Buffer.from('%PDF-1.4\n').copy(buffer);

    await expectPdfError(parsePdf(buffer), 'FILE_TOO_LARGE');
  });

  it('throws TOO_MANY_PAGES when PDF page count exceeds MAX_PAGES', async () => {
    const pages = Array.from({ length: env.MAX_PAGES + 1 }, (_, i) => `Page ${i + 1}`);
    const buffer = await buildTextPdf(pages);

    await expectPdfError(parsePdf(buffer), 'TOO_MANY_PAGES');
  });

  it('throws PARSE_FAILED for corrupted PDF bytes without leaking internals', async () => {
    const buffer = Buffer.from('%PDF-1.4\ncorrupted-body-without-xref', 'utf8');
    const error = await expectPdfError(parsePdf(buffer), 'PARSE_FAILED');
    expect(error.message).not.toMatch(/InvalidPDFException|stack/i);
  });

  it('parses 5 PDFs concurrently with Promise.all returning separate, accurate results', async () => {
    const inputs = await Promise.all(
      [1, 2, 3, 4, 5].map(async (index) => ({
        index,
        marker: `CONCURRENT_DOC_${index}_MARKER`,
        buffer: await buildTextPdf([`Doc ${index} Header\nCONCURRENT_DOC_${index}_MARKER`]),
      })),
    );

    const results = await Promise.all(inputs.map((item) => parsePdf(item.buffer)));

    results.forEach((result, i) => {
      const expected = inputs[i];
      expect(expected).toBeDefined();
      expect(result.pageCount).toBe(1);
      expect(result.pages[0]?.page).toBe(1);
      expect(result.pages[0]?.text).toContain(expected?.marker ?? '');

      for (const other of inputs) {
        if (other.index !== expected?.index) {
          expect(result.pages[0]?.text).not.toContain(other.marker);
        }
      }
    });
  });

  it('logs only job-safe metadata and never document text', async () => {
    const secretPhrase = 'CONFIDENTIAL_CUSTOMER_TEXT_9981';
    const buffer = await buildTextPdf([secretPhrase]);
    const infoSpy = vi.spyOn(logger, 'info');

    try {
      await parsePdf(buffer);
      expect(infoSpy).toHaveBeenCalled();
      const serializedCalls = JSON.stringify(infoSpy.mock.calls);
      expect(serializedCalls).not.toContain(secretPhrase);
      expect(serializedCalls).toContain('pageCount');
      expect(serializedCalls).toContain('byteSize');
    } finally {
      infoSpy.mockRestore();
    }
  });
});
