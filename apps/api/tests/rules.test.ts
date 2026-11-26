import { describe, expect, it } from 'vitest';
import {
  compileRule,
  evaluateRule,
  referencedPaths,
  RuleEvaluationError,
  RuleSyntaxError,
} from '../src/profiles/rules.js';

describe('safe rule evaluator', () => {
  it('evaluates arithmetic with standard operator precedence and parentheses', () => {
    expect(evaluateRule(compileRule('1 + 2 * 3 == 7'), {}).status).toBe('passed');
    expect(evaluateRule(compileRule('(1 + 2) * 3 == 9'), {}).status).toBe('passed');
    expect(evaluateRule(compileRule('10 - 3 - 2 == 5'), {}).status).toBe('passed');
    expect(evaluateRule(compileRule('-5 + 8 == 3'), {}).status).toBe('passed');
    expect(evaluateRule(compileRule('round(abs(-3.146), 2) == 3.15'), {}).status).toBe('passed');
  });

  it('uses absolute numeric tolerance of 0.01 for == and !=', () => {
    const rule = compileRule('a == b');
    expect(evaluateRule(rule, { a: 100.0, b: 100.005 }).status).toBe('passed');
    expect(evaluateRule(rule, { a: 100.0, b: 100.02 }).status).toBe('failed');

    const neRule = compileRule('a != b');
    expect(evaluateRule(neRule, { a: 100.0, b: 100.005 }).status).toBe('failed');
    expect(evaluateRule(neRule, { a: 100.0, b: 100.02 }).status).toBe('passed');
  });

  it('supports sum, count, min, and max over array paths and tracks referencedPaths', () => {
    const compiled = compileRule('sum(line_items.amount) == subtotal && count(line_items) == 3');
    expect(referencedPaths(compiled)).toEqual(['line_items.amount', 'subtotal', 'line_items']);

    const values = {
      line_items: [{ amount: 10.5 }, { amount: 20.25 }, { amount: 9.25 }],
      subtotal: 40.0,
    };
    expect(evaluateRule(compiled, values).status).toBe('passed');
    expect(evaluateRule(compileRule('min(line_items.amount) == 9.25'), values).status).toBe(
      'passed',
    );
    expect(evaluateRule(compileRule('max(line_items.amount) == 20.25'), values).status).toBe(
      'passed',
    );
  });

  it('supports string and ISO date comparisons', () => {
    const rule = compileRule('end_date >= effective_date && currency == "USD"');
    expect(
      evaluateRule(rule, {
        effective_date: '2026-01-15',
        end_date: '2026-12-31',
        currency: 'USD',
      }).status,
    ).toBe('passed');

    expect(
      evaluateRule(rule, {
        effective_date: '2026-05-01',
        end_date: '2026-04-30',
        currency: 'USD',
      }).status,
    ).toBe('failed');
  });

  it('returns skipped when any referenced value is null, undefined, or missing', () => {
    const rule = compileRule('subtotal + tax == total');
    expect(evaluateRule(rule, { subtotal: 100, tax: null, total: 100 }).status).toBe('skipped');
    expect(evaluateRule(rule, { subtotal: 100, total: 100 }).status).toBe('skipped');

    const arrayRule = compileRule('sum(line_items.amount) == subtotal');
    expect(
      evaluateRule(arrayRule, {
        line_items: [{ amount: 10 }, { amount: null }],
        subtotal: 10,
      }).status,
    ).toBe('skipped');
  });

  it('throws RuleSyntaxError with position on invalid syntax', () => {
    try {
      compileRule('subtotal + * total');
      throw new Error('Expected RuleSyntaxError');
    } catch (error) {
      expect(error).toBeInstanceOf(RuleSyntaxError);
      const syntaxErr = error as RuleSyntaxError;
      expect(syntaxErr.position).toBe(11);
      expect(syntaxErr.message).toMatch(/position 11/);
    }
  });

  it('throws a clear error on division by zero and wrong operand types', () => {
    expect(() => evaluateRule(compileRule('total / count == 10'), { total: 10, count: 0 })).toThrow(
      RuleEvaluationError,
    );
    expect(() => evaluateRule(compileRule('total / 0 == 1'), { total: 10 })).toThrow(
      /Division by zero/i,
    );
    expect(() => evaluateRule(compileRule('"abc" + 1 == 2'), {})).toThrow(RuleEvaluationError);
    expect(() => evaluateRule(compileRule('sum(subtotal) == 10'), { subtotal: 10 })).toThrow(
      RuleEvaluationError,
    );
  });

  it('rejects unknown functions and expressions longer than 200 characters', () => {
    expect(() => compileRule('avg(line_items.amount) == 10')).toThrow(RuleSyntaxError);
    expect(() => compileRule('a == ' + '1'.repeat(200))).toThrow(/200/);
  });

  it('blocks code execution vectors such as process.exit(), constructor access, and require()', () => {
    expect(() => compileRule('process.exit()')).toThrow(RuleSyntaxError);
    expect(() => compileRule('require("fs")')).toThrow(RuleSyntaxError);
    expect(() => compileRule('a.constructor == 1')).toThrow(RuleSyntaxError);
    expect(() => compileRule('__proto__ == 1')).toThrow(RuleSyntaxError);
    expect(() => compileRule('prototype == 1')).toThrow(RuleSyntaxError);
  });
});
