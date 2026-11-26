const MAX_EXPRESSION_LENGTH = 200;
const DEFAULT_NUMERIC_TOLERANCE = 0.01;
const FORBIDDEN_IDENTIFIERS = new Set(['__proto__', 'constructor', 'prototype']);
const AGGREGATE_FUNCTIONS = new Set(['sum', 'count', 'min', 'max']);
const MATH_FUNCTIONS = new Set(['abs', 'round']);

export class RuleSyntaxError extends Error {
  readonly position: number;

  constructor(message: string, position: number) {
    super(`${message} (at position ${position})`);
    this.name = 'RuleSyntaxError';
    this.position = position;
  }
}

export class RuleEvaluationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleEvaluationError';
  }
}

type TokenType =
  'number' | 'string' | 'boolean' | 'ident' | 'dot' | 'comma' | 'lparen' | 'rparen' | 'op' | 'eof';

interface Token {
  type: TokenType;
  value: string;
  position: number;
}

export type ExprNode =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'boolean'; value: boolean }
  | { kind: 'path'; path: string; segments: string[] }
  | { kind: 'unary'; op: '!' | '-'; arg: ExprNode }
  | { kind: 'binary'; op: BinaryOp; left: ExprNode; right: ExprNode }
  | { kind: 'call'; name: string; args: ExprNode[] };

type BinaryOp = '+' | '-' | '*' | '/' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '&&' | '||';

export interface CompiledRule {
  expression: string;
  ast: ExprNode;
  paths: string[];
}

export interface RuleEvalResult {
  status: 'passed' | 'failed' | 'skipped';
  message: string;
}

export interface EvaluateRuleOptions {
  tolerance?: number;
}

const SKIPPED = Symbol('SKIPPED');
type EvalValue = number | string | boolean | unknown[] | typeof SKIPPED;

function isDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isIdentStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isIdentPart(ch: string): boolean {
  return isIdentStart(ch) || isDigit(ch);
}

function tokenize(expr: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i]!;

    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i += 1;
      continue;
    }

    if (ch === '(') {
      tokens.push({ type: 'lparen', value: ch, position: i });
      i += 1;
      continue;
    }

    if (ch === ')') {
      tokens.push({ type: 'rparen', value: ch, position: i });
      i += 1;
      continue;
    }

    if (ch === '.') {
      tokens.push({ type: 'dot', value: ch, position: i });
      i += 1;
      continue;
    }

    if (ch === ',') {
      tokens.push({ type: 'comma', value: ch, position: i });
      i += 1;
      continue;
    }

    const twoChar = expr.slice(i, i + 2);
    if (
      twoChar === '==' ||
      twoChar === '!=' ||
      twoChar === '<=' ||
      twoChar === '>=' ||
      twoChar === '&&' ||
      twoChar === '||'
    ) {
      tokens.push({ type: 'op', value: twoChar, position: i });
      i += 2;
      continue;
    }

    if (
      ch === '+' ||
      ch === '-' ||
      ch === '*' ||
      ch === '/' ||
      ch === '<' ||
      ch === '>' ||
      ch === '!'
    ) {
      tokens.push({ type: 'op', value: ch, position: i });
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      const quote = ch;
      const start = i;
      i += 1;
      let str = '';
      let closed = false;

      while (i < expr.length) {
        const current = expr[i]!;
        if (current === '\\') {
          i += 1;
          if (i >= expr.length) {
            throw new RuleSyntaxError('Unterminated escape sequence in string literal', start);
          }
          str += expr[i]!;
          i += 1;
          continue;
        }
        if (current === quote) {
          closed = true;
          i += 1;
          break;
        }
        str += current;
        i += 1;
      }

      if (!closed) {
        throw new RuleSyntaxError('Unterminated string literal', start);
      }

      tokens.push({ type: 'string', value: str, position: start });
      continue;
    }

    if (isDigit(ch)) {
      const start = i;
      while (i < expr.length && isDigit(expr[i]!)) {
        i += 1;
      }
      if (i < expr.length && expr[i] === '.') {
        const next = expr[i + 1];
        if (next === undefined || !isDigit(next)) {
          throw new RuleSyntaxError('Invalid number literal', i);
        }
        i += 1;
        while (i < expr.length && isDigit(expr[i]!)) {
          i += 1;
        }
      }
      if (i < expr.length && isIdentStart(expr[i]!)) {
        throw new RuleSyntaxError('Invalid number literal', i);
      }
      tokens.push({ type: 'number', value: expr.slice(start, i), position: start });
      continue;
    }

    if (isIdentStart(ch)) {
      const start = i;
      while (i < expr.length && isIdentPart(expr[i]!)) {
        i += 1;
      }
      const ident = expr.slice(start, i);
      if (ident === 'true' || ident === 'false') {
        tokens.push({ type: 'boolean', value: ident, position: start });
      } else {
        tokens.push({ type: 'ident', value: ident, position: start });
      }
      continue;
    }

    throw new RuleSyntaxError(`Unexpected character "${ch}"`, i);
  }

  tokens.push({ type: 'eof', value: '', position: expr.length });
  return tokens;
}

class Parser {
  private index = 0;

  constructor(private readonly tokens: Token[]) {}

  parse(): ExprNode {
    const node = this.parseOr();
    const current = this.peek();
    if (current.type !== 'eof') {
      throw new RuleSyntaxError(
        `Unexpected token "${current.value || current.type}"`,
        current.position,
      );
    }
    return node;
  }

  private peek(): Token {
    return this.tokens[this.index] ?? this.tokens[this.tokens.length - 1]!;
  }

  private advance(): Token {
    const token = this.peek();
    if (this.index < this.tokens.length - 1) {
      this.index += 1;
    }
    return token;
  }

  private matchOp(...ops: string[]): Token | null {
    const token = this.peek();
    if (token.type === 'op' && ops.includes(token.value)) {
      return this.advance();
    }
    return null;
  }

  private parseOr(): ExprNode {
    let left = this.parseAnd();
    while (this.matchOp('||')) {
      const right = this.parseAnd();
      left = { kind: 'binary', op: '||', left, right };
    }
    return left;
  }

  private parseAnd(): ExprNode {
    let left = this.parseComparison();
    while (this.matchOp('&&')) {
      const right = this.parseComparison();
      left = { kind: 'binary', op: '&&', left, right };
    }
    return left;
  }

  private parseComparison(): ExprNode {
    const left = this.parseAdditive();
    const op = this.matchOp('==', '!=', '<', '<=', '>', '>=');
    if (!op) {
      return left;
    }
    const right = this.parseAdditive();
    const nextOp = this.peek();
    if (nextOp.type === 'op' && ['==', '!=', '<', '<=', '>', '>='].includes(nextOp.value)) {
      throw new RuleSyntaxError(
        'Chained comparisons are not supported; use && or ||',
        nextOp.position,
      );
    }
    return { kind: 'binary', op: op.value as BinaryOp, left, right };
  }

  private parseAdditive(): ExprNode {
    let left = this.parseMultiplicative();
    let op = this.matchOp('+', '-');
    while (op) {
      const right = this.parseMultiplicative();
      left = { kind: 'binary', op: op.value as '+' | '-', left, right };
      op = this.matchOp('+', '-');
    }
    return left;
  }

  private parseMultiplicative(): ExprNode {
    let left = this.parseUnary();
    let op = this.matchOp('*', '/');
    while (op) {
      const right = this.parseUnary();
      left = { kind: 'binary', op: op.value as '*' | '/', left, right };
      op = this.matchOp('*', '/');
    }
    return left;
  }

  private parseUnary(): ExprNode {
    const op = this.matchOp('!', '-');
    if (op) {
      return { kind: 'unary', op: op.value as '!' | '-', arg: this.parseUnary() };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): ExprNode {
    const token = this.peek();

    if (token.type === 'number') {
      this.advance();
      const parsed = Number(token.value);
      if (!Number.isFinite(parsed)) {
        throw new RuleSyntaxError(`Invalid number "${token.value}"`, token.position);
      }
      return { kind: 'number', value: parsed };
    }

    if (token.type === 'string') {
      this.advance();
      return { kind: 'string', value: token.value };
    }

    if (token.type === 'boolean') {
      this.advance();
      return { kind: 'boolean', value: token.value === 'true' };
    }

    if (token.type === 'lparen') {
      this.advance();
      const inner = this.parseOr();
      const close = this.peek();
      if (close.type !== 'rparen') {
        throw new RuleSyntaxError('Expected closing parenthesis ")"', close.position);
      }
      this.advance();
      return inner;
    }

    if (token.type === 'ident') {
      return this.parseIdentifierOrCall();
    }

    throw new RuleSyntaxError(
      `Expected expression, found "${token.value || 'end of input'}"`,
      token.position,
    );
  }

  private parsePathSegments(firstIdent: Token): string[] {
    if (FORBIDDEN_IDENTIFIERS.has(firstIdent.value)) {
      throw new RuleSyntaxError(`Forbidden identifier "${firstIdent.value}"`, firstIdent.position);
    }

    const segments = [firstIdent.value];
    while (this.peek().type === 'dot') {
      this.advance();
      const next = this.peek();
      if (next.type !== 'ident') {
        throw new RuleSyntaxError('Expected field name after "."', next.position);
      }
      if (FORBIDDEN_IDENTIFIERS.has(next.value)) {
        throw new RuleSyntaxError(`Forbidden identifier "${next.value}"`, next.position);
      }
      this.advance();
      segments.push(next.value);
    }
    return segments;
  }

  private parseIdentifierOrCall(): ExprNode {
    const ident = this.advance();

    if (this.peek().type === 'lparen') {
      const fnName = ident.value;
      const isAggregate = AGGREGATE_FUNCTIONS.has(fnName);
      const isMath = MATH_FUNCTIONS.has(fnName);
      if (!isAggregate && !isMath) {
        throw new RuleSyntaxError(`Unknown function "${fnName}"`, ident.position);
      }

      this.advance(); // consume '('
      const args: ExprNode[] = [];
      if (this.peek().type !== 'rparen') {
        args.push(this.parseOr());
        while (this.peek().type === 'comma') {
          this.advance();
          args.push(this.parseOr());
        }
      }

      const close = this.peek();
      if (close.type !== 'rparen') {
        throw new RuleSyntaxError(`Expected ")" after arguments to ${fnName}()`, close.position);
      }
      this.advance();

      if (isAggregate) {
        if (args.length !== 1 || args[0]?.kind !== 'path') {
          throw new RuleSyntaxError(
            `${fnName}() requires exactly one field path argument`,
            ident.position,
          );
        }
      } else if (fnName === 'abs') {
        if (args.length !== 1) {
          throw new RuleSyntaxError('abs() requires exactly 1 argument', ident.position);
        }
      } else if (fnName === 'round') {
        if (args.length < 1 || args.length > 2) {
          throw new RuleSyntaxError('round() requires 1 or 2 arguments', ident.position);
        }
      }

      return { kind: 'call', name: fnName, args };
    }

    const segments = this.parsePathSegments(ident);
    if (this.peek().type === 'lparen') {
      const lp = this.peek();
      throw new RuleSyntaxError(
        `Unknown or invalid function call "${segments.join('.')}"`,
        lp.position,
      );
    }

    return { kind: 'path', path: segments.join('.'), segments };
  }
}

function collectPaths(node: ExprNode, paths: Set<string>): void {
  switch (node.kind) {
    case 'number':
    case 'string':
    case 'boolean':
      return;
    case 'path':
      paths.add(node.path);
      return;
    case 'unary':
      collectPaths(node.arg, paths);
      return;
    case 'binary':
      collectPaths(node.left, paths);
      collectPaths(node.right, paths);
      return;
    case 'call':
      for (const arg of node.args) {
        collectPaths(arg, paths);
      }
  }
}

export function compileRule(expr: string): CompiledRule {
  if (typeof expr !== 'string') {
    throw new RuleSyntaxError('Rule expression must be a string', 0);
  }
  if (expr.length > MAX_EXPRESSION_LENGTH) {
    throw new RuleSyntaxError(
      `Rule expression exceeds maximum length of ${MAX_EXPRESSION_LENGTH} characters`,
      MAX_EXPRESSION_LENGTH,
    );
  }
  const trimmed = expr.trim();
  if (trimmed.length === 0) {
    throw new RuleSyntaxError('Rule expression cannot be empty', 0);
  }

  const tokens = tokenize(trimmed);
  const ast = new Parser(tokens).parse();
  const paths = new Set<string>();
  collectPaths(ast, paths);

  return {
    expression: trimmed,
    ast,
    paths: [...paths],
  };
}

export function referencedPaths(compiled: CompiledRule): string[] {
  return [...compiled.paths];
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function resolveSegments(current: unknown, segments: readonly string[]): unknown {
  if (current === null || current === undefined) {
    return SKIPPED;
  }

  if (segments.length === 0) {
    return current;
  }

  const [head, ...tail] = segments;
  if (!head || FORBIDDEN_IDENTIFIERS.has(head)) {
    return SKIPPED;
  }

  if (Array.isArray(current)) {
    const projected: unknown[] = [];
    for (const item of current) {
      const resolved = resolveSegments(item, segments);
      if (resolved === SKIPPED) {
        return SKIPPED;
      }
      projected.push(resolved);
    }
    return projected;
  }

  if (!isPlainRecord(current) || !Object.hasOwn(current, head)) {
    return SKIPPED;
  }

  return resolveSegments(current[head], tail);
}

function toEvalValue(raw: unknown): EvalValue {
  if (raw === SKIPPED || raw === null || raw === undefined) {
    return SKIPPED;
  }
  if (
    typeof raw === 'number' ||
    typeof raw === 'string' ||
    typeof raw === 'boolean' ||
    Array.isArray(raw)
  ) {
    return raw;
  }
  throw new RuleEvaluationError(`Unsupported value type "${typeof raw}" in rule expression`);
}

function requireNumber(val: EvalValue, context: string): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) {
    throw new RuleEvaluationError(`${context} requires a finite number`);
  }
  return val;
}

function requireNumericArray(val: EvalValue, fnName: string): number[] {
  if (!Array.isArray(val)) {
    throw new RuleEvaluationError(`${fnName}() requires an array path`);
  }
  const nums: number[] = [];
  for (const item of val) {
    if (typeof item !== 'number' || !Number.isFinite(item)) {
      throw new RuleEvaluationError(`${fnName}() requires an array of numbers`);
    }
    nums.push(item);
  }
  return nums;
}

function evaluateNode(
  node: ExprNode,
  values: Record<string, unknown>,
  tolerance: number,
): EvalValue {
  switch (node.kind) {
    case 'number':
    case 'string':
    case 'boolean':
      return node.value;

    case 'path':
      return toEvalValue(resolveSegments(values, node.segments));

    case 'unary': {
      const arg = evaluateNode(node.arg, values, tolerance);
      if (arg === SKIPPED) {
        return SKIPPED;
      }
      if (node.op === '!') {
        if (typeof arg !== 'boolean') {
          throw new RuleEvaluationError('Logical "!" requires a boolean operand');
        }
        return !arg;
      }
      return -requireNumber(arg, 'Unary "-"');
    }

    case 'call':
      return evaluateCall(node.name, node.args, values, tolerance);

    case 'binary':
      return evaluateBinary(node.op, node.left, node.right, values, tolerance);
  }
}

function evaluateCall(
  name: string,
  args: ExprNode[],
  values: Record<string, unknown>,
  tolerance: number,
): EvalValue {
  const firstArg = evaluateNode(args[0]!, values, tolerance);
  if (firstArg === SKIPPED) {
    return SKIPPED;
  }

  switch (name) {
    case 'count': {
      if (!Array.isArray(firstArg)) {
        throw new RuleEvaluationError('count() requires an array path');
      }
      return firstArg.length;
    }
    case 'sum': {
      const nums = requireNumericArray(firstArg, 'sum');
      return nums.reduce((acc, n) => acc + n, 0);
    }
    case 'min': {
      const nums = requireNumericArray(firstArg, 'min');
      if (nums.length === 0) {
        return SKIPPED;
      }
      return Math.min(...nums);
    }
    case 'max': {
      const nums = requireNumericArray(firstArg, 'max');
      if (nums.length === 0) {
        return SKIPPED;
      }
      return Math.max(...nums);
    }
    case 'abs': {
      return Math.abs(requireNumber(firstArg, 'abs()'));
    }
    case 'round': {
      const value = requireNumber(firstArg, 'round()');
      let digits = 0;
      if (args.length === 2) {
        const secondArg = evaluateNode(args[1]!, values, tolerance);
        if (secondArg === SKIPPED) {
          return SKIPPED;
        }
        digits = requireNumber(secondArg, 'round() digits');
        if (!Number.isInteger(digits) || digits < 0 || digits > 10) {
          throw new RuleEvaluationError('round() digits must be an integer between 0 and 10');
        }
      }
      const factor = 10 ** digits;
      return Math.round(value * factor) / factor;
    }
    default:
      throw new RuleEvaluationError(`Unknown function "${name}"`);
  }
}

function evaluateBinary(
  op: BinaryOp,
  leftNode: ExprNode,
  rightNode: ExprNode,
  values: Record<string, unknown>,
  tolerance: number,
): EvalValue {
  const left = evaluateNode(leftNode, values, tolerance);
  const right = evaluateNode(rightNode, values, tolerance);

  if (left === SKIPPED || right === SKIPPED) {
    return SKIPPED;
  }

  if (op === '&&' || op === '||') {
    if (typeof left !== 'boolean' || typeof right !== 'boolean') {
      throw new RuleEvaluationError(`Operator "${op}" requires boolean operands`);
    }
    return op === '&&' ? left && right : left || right;
  }

  if (op === '+' || op === '-' || op === '*' || op === '/') {
    const a = requireNumber(left, `Operator "${op}"`);
    const b = requireNumber(right, `Operator "${op}"`);
    if (op === '+') return a + b;
    if (op === '-') return a - b;
    if (op === '*') return a * b;
    if (b === 0) {
      throw new RuleEvaluationError('Division by zero');
    }
    return a / b;
  }

  if (typeof left === 'number' && typeof right === 'number') {
    switch (op) {
      case '==':
        return Math.abs(left - right) <= tolerance;
      case '!=':
        return Math.abs(left - right) > tolerance;
      case '<':
        return left < right;
      case '<=':
        return left <= right;
      case '>':
        return left > right;
      case '>=':
        return left >= right;
    }
  }

  if (typeof left === 'string' && typeof right === 'string') {
    switch (op) {
      case '==':
        return left === right;
      case '!=':
        return left !== right;
      case '<':
        return left < right;
      case '<=':
        return left <= right;
      case '>':
        return left > right;
      case '>=':
        return left >= right;
    }
  }

  if (typeof left === 'boolean' && typeof right === 'boolean' && (op === '==' || op === '!=')) {
    return op === '==' ? left === right : left !== right;
  }

  throw new RuleEvaluationError(
    `Cannot compare "${typeof left}" and "${typeof right}" with "${op}"`,
  );
}

export function evaluateRule(
  compiled: CompiledRule,
  values: Record<string, unknown>,
  options: EvaluateRuleOptions = {},
): RuleEvalResult {
  const tolerance = options.tolerance ?? DEFAULT_NUMERIC_TOLERANCE;
  if (!Number.isFinite(tolerance) || tolerance < 0) {
    throw new RuleEvaluationError('Tolerance must be a non-negative finite number');
  }

  const result = evaluateNode(compiled.ast, values, tolerance);
  if (result === SKIPPED) {
    return {
      status: 'skipped',
      message: `Skipped rule "${compiled.expression}" because a referenced value is missing`,
    };
  }

  if (typeof result !== 'boolean') {
    throw new RuleEvaluationError('Rule expression must evaluate to a boolean');
  }

  return result
    ? { status: 'passed', message: `Rule passed: ${compiled.expression}` }
    : { status: 'failed', message: `Rule failed: ${compiled.expression}` };
}
