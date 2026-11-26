import { describe, expect, it } from 'vitest';
import {
  FieldResultSchema,
  JobSchema,
  PageTextSchema,
  ParsedDocumentSchema,
  ProfileSchema,
  ProfileSummarySchema,
} from '../src/index.js';

describe('domain schemas', () => {
  it('accepts a valid profile and defaults rules to an empty list', () => {
    const profile = ProfileSchema.parse({
      id: 'invoice',
      label: 'Invoice',
      fields: [{ key: 'total', type: 'number', required: true }],
    });
    expect(profile.rules).toEqual([]);
  });

  it('rejects a profile with no fields, duplicate keys, or invalid id/key format', () => {
    expect(ProfileSchema.safeParse({ id: 'x', label: 'X', fields: [] }).success).toBe(false);
    expect(
      ProfileSchema.safeParse({
        id: 'Bad_Id',
        label: 'Bad',
        fields: [{ key: 'total', type: 'number' }],
      }).success,
    ).toBe(false);
    expect(
      ProfileSchema.safeParse({
        id: 'dup',
        label: 'Dup',
        fields: [
          { key: 'total', type: 'number' },
          { key: 'total', type: 'number' },
        ],
      }).success,
    ).toBe(false);
    expect(
      ProfileSchema.safeParse({
        id: 'bad-key',
        label: 'Bad Key',
        fields: [{ key: 'NotSnake', type: 'string' }],
      }).success,
    ).toBe(false);
  });

  it('rejects nested arrays and itemFields on non-array fields', () => {
    expect(
      ProfileSchema.safeParse({
        id: 'nested',
        label: 'Nested',
        fields: [
          {
            key: 'outer',
            type: 'array',
            itemFields: [
              {
                key: 'inner',
                type: 'array',
                itemFields: [{ key: 'val', type: 'string' }],
              },
            ],
          },
        ],
      }).success,
    ).toBe(false);

    expect(
      ProfileSchema.safeParse({
        id: 'non-array',
        label: 'Non Array',
        fields: [
          {
            key: 'total',
            type: 'number',
            itemFields: [{ key: 'sub', type: 'number' }],
          },
        ],
      }).success,
    ).toBe(false);
  });

  it('validates ProfileSummary', () => {
    const summary = ProfileSummarySchema.parse({
      id: 'delivery-note',
      label: 'Delivery Note',
      description: 'Shipment details',
      fieldCount: 10,
    });
    expect(summary.fieldCount).toBe(10);
  });

  it('requires confidence between 0 and 1', () => {
    expect(FieldResultSchema.safeParse({ value: 'a', confidence: 1.5 }).success).toBe(false);
    expect(
      FieldResultSchema.safeParse({
        value: 'a',
        confidence: 0.9,
        evidence: { page: 1, quote: 'Total 10' },
      }).success,
    ).toBe(true);
  });

  it('defaults tenantId to demo and rejects unknown status', () => {
    const job = JobSchema.parse({
      id: 'j1',
      profileId: 'invoice',
      status: 'processing',
      createdAt: new Date().toISOString(),
    });
    expect(job.tenantId).toBe('demo');
    expect(JobSchema.safeParse({ ...job, status: 'bogus' }).success).toBe(false);
  });

  it('validates PageText and ParsedDocument with 1-based page numbers', () => {
    expect(PageTextSchema.safeParse({ page: 0, text: 'hello' }).success).toBe(false);
    const parsed = ParsedDocumentSchema.parse({
      pages: [{ page: 1, text: 'hello' }],
      pageCount: 1,
      charCount: 5,
    });
    expect(parsed.pages[0]?.page).toBe(1);
    expect(parsed.charCount).toBe(5);
  });
});
