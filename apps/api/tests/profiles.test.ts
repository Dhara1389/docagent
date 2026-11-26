import { describe, expect, it } from 'vitest';
import {
  getProfile,
  listProfiles,
  loadProfiles,
  loadProfilesFromList,
  validateProfileDefinition,
} from '../src/profiles/loader.js';

describe('profile loader', () => {
  it('loads invoice, contract, and delivery-note profiles and validates their rules', () => {
    const profiles = loadProfiles();
    expect(profiles.map((p) => p.id).sort()).toEqual(['contract', 'delivery-note', 'invoice']);

    const summaries = listProfiles();
    expect(summaries).toHaveLength(3);
    expect(getProfile('invoice')?.fields.length).toBeGreaterThanOrEqual(8);
    expect(getProfile('contract')?.rules).toEqual(['end_date >= effective_date']);
    expect(getProfile('delivery-note')?.rules).toEqual(['sum(items.quantity) == total_quantity']);
    expect(getProfile('missing')).toBeUndefined();
  });

  it('rejects duplicate field keys, duplicate profile ids, bad rules, and unknown field paths', () => {
    expect(() =>
      validateProfileDefinition({
        id: 'dup-fields',
        label: 'Dup Fields',
        fields: [
          { key: 'total', type: 'number' },
          { key: 'total', type: 'number' },
        ],
      }),
    ).toThrow(/Duplicate field keys/);

    expect(() =>
      loadProfilesFromList([
        { id: 'same-id', label: 'First', fields: [{ key: 'a', type: 'string' }] },
        { id: 'same-id', label: 'Second', fields: [{ key: 'b', type: 'string' }] },
      ]),
    ).toThrow(/Duplicate profile id "same-id"/);

    expect(() =>
      validateProfileDefinition({
        id: 'bad-rule',
        label: 'Bad Rule',
        fields: [{ key: 'total', type: 'number' }],
        rules: ['total + == 1'],
      }),
    ).toThrow(/bad-rule/);

    expect(() =>
      validateProfileDefinition({
        id: 'unknown-field',
        label: 'Unknown Field',
        fields: [{ key: 'total', type: 'number' }],
        rules: ['subtotal + tax == total'],
      }),
    ).toThrow(/unknown-field.*unknown field "subtotal"/);

    expect(() =>
      validateProfileDefinition({
        id: 'bad-item-rule',
        label: 'Bad Item Rule',
        fields: [
          {
            key: 'items',
            type: 'array',
            itemFields: [{ key: 'qty', type: 'number' }],
            itemRules: ['qty * missing_price == 10'],
          },
        ],
      }),
    ).toThrow(/bad-item-rule\.items.*missing_price/);
  });
});
