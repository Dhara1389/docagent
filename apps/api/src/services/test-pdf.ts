import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import { isPdfParseError } from './pdf.errors.js';
import { parsePdf } from './pdf.service.js';

const PREVIEW_LENGTH = 120;

async function resolveInputPath(inputPath: string): Promise<string> {
  if (path.isAbsolute(inputPath)) {
    return inputPath;
  }

  const cwdCandidate = path.resolve(process.cwd(), inputPath);
  try {
    await access(cwdCandidate);
    return cwdCandidate;
  } catch {
    const initCwd = process.env.INIT_CWD;
    if (initCwd) {
      return path.resolve(initCwd, inputPath);
    }
    return cwdCandidate;
  }
}

async function main(): Promise<void> {
  const inputPath = process.argv[2];
  if (!inputPath) {
    console.error('Usage: npm run pdf:test -w @docagent/api -- <path-to-pdf>');
    process.exit(1);
  }

  try {
    console.log(
      'NOTE: For local development only. Do not print or log document text in production.',
    );

    const resolvedPath = await resolveInputPath(inputPath);
    const buffer = await readFile(resolvedPath);
    const parsed = await parsePdf(buffer);

    console.log(`Page count: ${parsed.pageCount}`);
    console.log(`Total characters: ${parsed.charCount}`);

    for (const page of parsed.pages) {
      console.log(`\n--- Page ${page.page} (${page.text.length} chars) ---`);
      console.log(page.text.slice(0, PREVIEW_LENGTH));
    }
  } catch (error) {
    if (isPdfParseError(error)) {
      console.error(`Error [${error.code}]: ${error.message}`);
    } else {
      const message = error instanceof Error ? error.message : String(error);
      console.error(`Error running PDF test: ${message}`);
    }
    process.exit(1);
  }
}

void main();
