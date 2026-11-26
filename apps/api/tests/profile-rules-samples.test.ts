import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getProfile } from '../src/profiles/loader.js';
import { checkRequired, evaluateProfileRules } from '../src/profiles/schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));

function loadExpectedInvoice(filename: string): Record<string, unknown> {
  const candidates = [
    path.resolve(here, '../evals/expected', filename),
    path.resolve(here, '../evals/samples/expected', filename),
  ];

  const match = candidates.find((candidate) => existsSync(candidate));
  if (!match) {
    throw new Error(`Expected fixture not found: ${filename}`);
  }
  return JSON.parse(readFileSync(match, 'utf8')) as Record<string, unknown>;
}

describe('invoice profile rules against expected sample JSONs', () => {
  it.each([
    ['US (Brightline)', 'invoice-us-brightline.json'],
    ['UK (Harlow)', 'invoice-uk-harlow.json'],
    ['DE multi-page (Mueller)', 'invoice-de-mueller-multipage.json'],
  ])('passes every invoice rule for %s', (_label, filename) => {
    const invoiceProfile = getProfile('invoice');
    expect(invoiceProfile).toBeDefined();

    const expected = loadExpectedInvoice(filename);
    const requiredIssues = checkRequired(invoiceProfile!, expected);
    expect(requiredIssues).toEqual([]);

    const ruleResults = evaluateProfileRules(invoiceProfile!, expected);
    expect(ruleResults.length).toBeGreaterThanOrEqual(3);
    for (const result of ruleResults) {
      expect(result.status).toBe('passed');
    }
  });
});
