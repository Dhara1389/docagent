import {
  EvidenceSchema,
  type FieldDefinition,
  type FieldResult,
  type Issue,
  type Profile,
} from '@docagent/domain';
import { z } from 'zod';
import { compileRule, evaluateRule, RuleEvaluationError, RuleSyntaxError } from './rules.js';

export interface ProfileRuleResult {
  rule: string;
  status: 'passed' | 'failed' | 'skipped';
  message: string;
  itemIndex?: number;
}

const ISO_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidIsoDate(value: string): boolean {
  const match = ISO_DATE_REGEX.exec(value);
  if (!match) {
    return false;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function stripSurroundingCurrency(raw: string): string {
  // Strip currency symbols anywhere at edges and alphabetic currency codes at start/end (e.g. "EUR 22.011,00", "100 USD").
  let s = raw.trim();
  s = s.replace(/^[\p{Sc}\s]+|[\p{Sc}\s]+$/gu, '');
  s = s.replace(/^[A-Za-z]{1,5}(?=[\s+\-\d.,\p{Sc}])|(?<=[\s\d.,\p{Sc}])[A-Za-z]{1,5}$/gu, '');
  s = s.replace(/^[\p{Sc}\s]+|[\p{Sc}\s]+$/gu, '');
  return s;
}

function parseFormattedUnsignedNumber(core: string): number | null {
  if (core.length === 0) {
    return null;
  }
  if (!/^(?:\d+(?:[.,]\d+)*|\.\d+|,\d+)$/.test(core)) {
    return null;
  }

  const hasComma = core.includes(',');
  const hasDot = core.includes('.');

  let normalized: string;

  if (hasComma && hasDot) {
    const lastComma = core.lastIndexOf(',');
    const lastDot = core.lastIndexOf('.');
    const decimalSep = lastComma > lastDot ? ',' : '.';
    const thousandsSep = decimalSep === ',' ? '.' : ',';

    const decimalParts = core.split(decimalSep);
    if (decimalParts.length !== 2) {
      return null;
    }

    const intPart = decimalParts[0]!;
    const fracPart = decimalParts[1]!;
    if (intPart.length === 0 || fracPart.length === 0) {
      return null;
    }

    const thousandsGroups = intPart.split(thousandsSep);
    if (
      thousandsGroups.some((g, idx) => (idx === 0 ? g.length < 1 || g.length > 3 : g.length !== 3))
    ) {
      return null;
    }

    normalized = `${thousandsGroups.join('')}.${fracPart}`;
  } else if (hasComma || hasDot) {
    const sep = hasComma ? ',' : '.';
    const parts = core.split(sep);

    if (parts.length > 2) {
      const validGroups = parts.every((g, idx) =>
        idx === 0 ? g.length >= 1 && g.length <= 3 : g.length === 3,
      );
      if (!validGroups) {
        return null;
      }
      normalized = parts.join('');
    } else {
      const intPart = parts[0]!;
      const fracPart = parts[1]!;
      if (intPart.length > 0 && intPart !== '0' && fracPart.length === 3) {
        normalized = `${intPart}${fracPart}`;
      } else {
        normalized = `${intPart || '0'}.${fracPart}`;
      }
    }
  } else {
    normalized = core;
  }

  const num = Number(normalized);
  return Number.isFinite(num) ? num : null;
}

/**
 * Coerce formatted numbers (e.g. "$1,234.56", "EUR 22.011,00", "1,234") into a finite number,
 * or return null for unparseable input.
 */
export function coerceNumber(input: unknown): number | null {
  if (typeof input === 'number') {
    return Number.isFinite(input) ? input : null;
  }
  if (typeof input !== 'string') {
    return null;
  }

  let s = stripSurroundingCurrency(input);
  if (s.length === 0) {
    return null;
  }

  let sign = 1;
  if (s.startsWith('-')) {
    sign = -1;
    s = stripSurroundingCurrency(s.slice(1));
  } else if (s.startsWith('+')) {
    s = stripSurroundingCurrency(s.slice(1));
  }

  // Collapse internal spaces (e.g. "1 234,56") once currency words are removed.
  const compact = s.replace(/\s+/g, '');
  const parsed = parseFormattedUnsignedNumber(compact);
  if (parsed === null) {
    return null;
  }
  const signed = sign * parsed;
  return Object.is(signed, -0) ? 0 : signed;
}

export function buildFieldValueSchema(field: FieldDefinition): z.ZodTypeAny {
  switch (field.type) {
    case 'string':
      return z.string().trim().nullable();

    case 'number':
      return z.preprocess((val) => {
        if (val === null) {
          return null;
        }
        const coerced = coerceNumber(val);
        return coerced === null ? val : coerced;
      }, z.number().finite().nullable());

    case 'date':
      return z
        .string()
        .trim()
        .refine(isValidIsoDate, { message: 'Date must be a valid ISO YYYY-MM-DD calendar date' })
        .nullable();

    case 'boolean':
      return z.boolean().nullable();

    case 'array': {
      const shape: Record<string, z.ZodTypeAny> = {};
      for (const itemField of field.itemFields ?? []) {
        shape[itemField.key] = buildFieldValueSchema(itemField);
      }
      return z.array(z.object(shape)).nullable();
    }
  }
}

export function buildExtractionSchema(profile: Profile): z.ZodObject<Record<string, z.ZodTypeAny>> {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const field of profile.fields) {
    shape[field.key] = z.object({
      value: buildFieldValueSchema(field),
      confidence: z.number().min(0).max(1),
      evidence: EvidenceSchema.optional(),
    });
  }
  return z.object(shape);
}

export function checkRequired(profile: Profile, values: Record<string, unknown>): Issue[] {
  const issues: Issue[] = [];
  for (const field of profile.fields) {
    if (!field.required) {
      continue;
    }
    const raw = Object.hasOwn(values, field.key) ? values[field.key] : undefined;
    const isEmptyString = typeof raw === 'string' && raw.trim() === '';
    if (raw === undefined || raw === null || isEmptyString) {
      issues.push({
        field: field.key,
        message: `Required field "${field.key}" is missing or empty`,
      });
    }
  }
  return issues;
}

export function extractionToValues(
  extraction: Record<string, Pick<FieldResult, 'value'>>,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(extraction)) {
    if (Object.hasOwn(extraction, key)) {
      values[key] = entry.value;
    }
  }
  return values;
}

function runSingleRule(
  ruleExpr: string,
  values: Record<string, unknown>,
  itemIndex?: number,
): ProfileRuleResult {
  try {
    const compiled = compileRule(ruleExpr);
    const result = evaluateRule(compiled, values);
    return {
      rule: ruleExpr,
      status: result.status,
      message: result.message,
      ...(itemIndex !== undefined ? { itemIndex } : {}),
    };
  } catch (error) {
    const message =
      error instanceof RuleEvaluationError || error instanceof RuleSyntaxError
        ? error.message
        : 'Rule evaluation failed';
    return {
      rule: ruleExpr,
      status: 'failed',
      message,
      ...(itemIndex !== undefined ? { itemIndex } : {}),
    };
  }
}

export function evaluateProfileRules(
  profile: Profile,
  values: Record<string, unknown>,
): ProfileRuleResult[] {
  const results: ProfileRuleResult[] = [];

  for (const ruleExpr of profile.rules) {
    results.push(runSingleRule(ruleExpr, values));
  }

  for (const field of profile.fields) {
    if (field.type !== 'array' || !field.itemRules || field.itemRules.length === 0) {
      continue;
    }

    const items = Object.hasOwn(values, field.key) ? values[field.key] : undefined;
    if (!Array.isArray(items)) {
      continue;
    }

    for (let itemIndex = 0; itemIndex < items.length; itemIndex += 1) {
      const rawItem = items[itemIndex];
      const itemValues =
        typeof rawItem === 'object' && rawItem !== null && !Array.isArray(rawItem)
          ? (rawItem as Record<string, unknown>)
          : {};

      for (const ruleExpr of field.itemRules) {
        results.push(runSingleRule(ruleExpr, itemValues, itemIndex));
      }
    }
  }

  return results;
}
