import type { Profile } from '@docagent/domain';
import { describe, expect, it } from 'vitest';
import {
  buildExtractionSchema,
  buildFieldValueSchema,
  checkRequired,
  coerceNumber,
  evaluateProfileRules,
  extractionToValues,
} from '../src/profiles/schema.js';

describe('coerceNumber', () => {
  it.each([
    ['1,234.56', 1234.56],
    ['1.234,56', 1234.56],
    ['$1,234.56', 1234.56],
    ['EUR 22.011,00', 22011],
    ['776,70', 776.7],
    ['1.065,00', 1065],
    ['1,234', 1234],
    ['abc', null],
  ])('coerces %j to %j', (input, expected) => {
    expect(coerceNumber(input)).toBe(expected);
  });

  it('handles raw finite numbers, signs, and invalid inputs', () => {
    expect(coerceNumber(42.5)).toBe(42.5);
    expect(coerceNumber('-$1,234.56')).toBe(-1234.56);
    expect(coerceNumber(Number.NaN)).toBeNull();
    expect(coerceNumber(null)).toBeNull();
  });
});

describe('schema builder', () => {
  const sampleProfile: Profile = {
    id: 'test-invoice',
    label: 'Test Invoice',
    fields: [
      { key: 'vendor', type: 'string', required: true },
      { key: 'invoice_date', type: 'date', required: true },
      { key: 'paid', type: 'boolean' },
      { key: 'total', type: 'number', required: true },
      {
        key: 'line_items',
        type: 'array',
        itemFields: [
          { key: 'description', type: 'string' },
          { key: 'quantity', type: 'number' },
          { key: 'unit_price', type: 'number' },
          { key: 'amount', type: 'number' },
        ],
        itemRules: ['quantity * unit_price == amount'],
      },
    ],
    rules: ['sum(line_items.amount) == total'],
  };

  it('validates ISO dates and rejects invalid calendar dates like 2026-02-30', () => {
    const dateSchema = buildFieldValueSchema({ key: 'd', type: 'date' });
    expect(dateSchema.safeParse('2026-10-12').success).toBe(true);
    expect(dateSchema.safeParse('2024-02-29').success).toBe(true);
    expect(dateSchema.safeParse('2026-02-30').success).toBe(false);
    expect(dateSchema.safeParse('2026-02-29').success).toBe(false);
    expect(dateSchema.safeParse(null).success).toBe(true);
  });

  it('builds array schemas from itemFields and rejects unparseable numbers', () => {
    const arraySchema = buildFieldValueSchema(sampleProfile.fields[4]!);
    expect(
      arraySchema.safeParse([
        { description: '  Desk  ', quantity: '2', unit_price: '$50.00', amount: '100,00' },
      ]).success,
    ).toBe(true);
    expect(
      arraySchema.safeParse([{ description: 'Desk', quantity: 'abc', unit_price: 50, amount: 100 }])
        .success,
    ).toBe(false);
  });

  it('enforces confidence range 0..1 and supports extractionToValues', () => {
    const extractionSchema = buildExtractionSchema(sampleProfile);
    const valid = extractionSchema.parse({
      vendor: { value: ' Acme Corp ', confidence: 0.95, evidence: { page: 1, quote: 'Acme Corp' } },
      invoice_date: { value: '2026-10-12', confidence: 0.9 },
      paid: { value: false, confidence: 0.8 },
      total: { value: '$100.00', confidence: 0.99 },
      line_items: {
        value: [{ description: 'Item', quantity: 2, unit_price: 50, amount: 100 }],
        confidence: 0.92,
      },
    });

    const values = extractionToValues(valid);
    expect(values['vendor']).toBe('Acme Corp');
    expect(values['total']).toBe(100);

    expect(
      extractionSchema.safeParse({
        ...valid,
        vendor: { value: 'Acme', confidence: 1.2 },
      }).success,
    ).toBe(false);
  });

  it('reports required-field issues and evaluates profile and item rules', () => {
    const issues = checkRequired(sampleProfile, {
      vendor: '  ',
      invoice_date: null,
      total: 100,
    });
    expect(issues.map((i) => i.field)).toEqual(['vendor', 'invoice_date']);

    const ruleResults = evaluateProfileRules(sampleProfile, {
      total: 100,
      line_items: [
        { description: 'A', quantity: 2, unit_price: 30, amount: 60 },
        { description: 'B', quantity: 1, unit_price: 40, amount: 40 },
      ],
    });
    expect(ruleResults).toHaveLength(3);
    expect(ruleResults.every((r) => r.status === 'passed')).toBe(true);
  });
});
