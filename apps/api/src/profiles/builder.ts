import {
  ProfileSchema,
  type FieldDefinition,
  type FieldType,
  type Profile,
} from '@docagent/domain';

const MAX_CUSTOM_FIELDS = 20;
const MAX_LABEL_LENGTH = 60;
const MAX_LABEL_WORDS = 8;
const MAX_DESCRIPTION_LENGTH = 80;
const MAX_KEY_LENGTH = 40;

const ALLOWED_CUSTOM_TYPES = new Set<Exclude<FieldType, 'array'>>([
  'string',
  'number',
  'date',
  'boolean',
]);

const RESERVED_KEYS = new Set([
  'id',
  'job_id',
  'tenant_id',
  'profile_id',
  'status',
  'result',
  'issues',
  'attempts',
  'value',
  'confidence',
  'evidence',
  'constructor',
  '__proto__',
  'prototype',
  'to_string',
  'value_of',
]);

const PROMPT_INJECTION_PATTERNS = [
  /\b(?:ignore|disregard|forget|override)\s+(?:all\s+|any\s+)?(?:previous|prior|above|system)\s+instructions?\b/i,
  /\b(?:print|reveal|dump|leak|expose|show)\s+(?:all\s+|the\s+)?(?:secrets?|passwords?|api\s*keys?|tokens?|system\s+prompt)\b/i,
  /\bsystem\s+prompt\b/i,
  /\byou\s+are\s+now\b/i,
];

function stripControlChars(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const code = ch.charCodeAt(0);
    if (code < 0x20 || code === 0x7f) {
      out += ' ';
    } else {
      out += ch;
    }
  }
  return out;
}

function stripControlAndDisallowedChars(raw: string): string {
  return stripControlChars(raw)
    .replace(/[^\p{L}\p{N} _\-:]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function toSnakeCaseKey(label: string): string {
  let normalized = label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');

  if (normalized.length === 0) {
    throw new Error(`Custom field label "${label}" does not produce a valid field key`);
  }

  if (/^[0-9]/.test(normalized)) {
    normalized = `f_${normalized}`;
  }

  return normalized.slice(0, MAX_KEY_LENGTH).replace(/_+$/g, '');
}

function deduplicateKey(baseKey: string, usedKeys: Set<string>): string {
  if (!usedKeys.has(baseKey)) {
    usedKeys.add(baseKey);
    return baseKey;
  }

  let suffix = 2;
  while (true) {
    const suffixText = `_${suffix}`;
    const trimmedBase = baseKey.slice(0, MAX_KEY_LENGTH - suffixText.length).replace(/_+$/g, '');
    const candidate = `${trimmedBase}${suffixText}`;
    if (!usedKeys.has(candidate)) {
      usedKeys.add(candidate);
      return candidate;
    }
    suffix += 1;
  }
}

function parseEntry(rawEntry: string): { label: string; type: Exclude<FieldType, 'array'> } {
  const sanitized = stripControlAndDisallowedChars(rawEntry);
  if (sanitized.length === 0) {
    throw new Error('Custom field entry cannot be empty');
  }

  const colonIndex = sanitized.indexOf(':');
  let rawLabel = sanitized;
  let fieldType: Exclude<FieldType, 'array'> = 'string';

  if (colonIndex !== -1) {
    if (sanitized.indexOf(':', colonIndex + 1) !== -1) {
      throw new Error(`Invalid custom field entry "${sanitized}": multiple ":" separators`);
    }
    rawLabel = sanitized.slice(0, colonIndex).trim();
    const rawType = sanitized
      .slice(colonIndex + 1)
      .trim()
      .toLowerCase();
    if (!ALLOWED_CUSTOM_TYPES.has(rawType as Exclude<FieldType, 'array'>)) {
      throw new Error(
        `Invalid field type "${rawType}" in "${rawLabel}". Allowed types: string, number, date, boolean`,
      );
    }
    fieldType = rawType as Exclude<FieldType, 'array'>;
  }

  const label = rawLabel.replace(/:/g, '').replace(/\s+/g, ' ').trim();
  if (label.length === 0) {
    throw new Error('Custom field label cannot be empty');
  }

  if (label.length > MAX_LABEL_LENGTH) {
    throw new Error(
      `Custom field label "${label.slice(0, 30)}..." exceeds ${MAX_LABEL_LENGTH} characters`,
    );
  }

  const words = label.split(/\s+/).filter((word) => word.length > 0);
  if (words.length > MAX_LABEL_WORDS) {
    throw new Error(`Custom field label "${label}" exceeds maximum of ${MAX_LABEL_WORDS} words`);
  }

  for (const pattern of PROMPT_INJECTION_PATTERNS) {
    if (pattern.test(label)) {
      throw new Error(`Rejected suspicious instruction-like custom field label "${label}"`);
    }
  }

  return { label, type: fieldType };
}

export function buildCustomProfile(input: string | string[]): Profile {
  const rawEntries = Array.isArray(input)
    ? input.flatMap((item) => item.split(/[\r\n,]+/))
    : input.split(/[\r\n,]+/);

  const entries = rawEntries.map((item) => item.trim()).filter((item) => item.length > 0);
  if (entries.length === 0) {
    throw new Error('Custom profile requires at least one field');
  }

  if (entries.length > MAX_CUSTOM_FIELDS) {
    throw new Error(`Custom profile supports at most ${MAX_CUSTOM_FIELDS} fields`);
  }

  const usedKeys = new Set<string>();
  const fields: FieldDefinition[] = [];

  for (const entry of entries) {
    const { label, type } = parseEntry(entry);
    const baseKey = toSnakeCaseKey(label);

    if (RESERVED_KEYS.has(baseKey)) {
      throw new Error(`Field key "${baseKey}" (from "${label}") is reserved`);
    }

    const key = deduplicateKey(baseKey, usedKeys);
    if (RESERVED_KEYS.has(key)) {
      throw new Error(`Field key "${key}" is reserved`);
    }

    fields.push({
      key,
      label,
      type,
      description: label.slice(0, MAX_DESCRIPTION_LENGTH),
    });
  }

  return ProfileSchema.parse({
    id: 'custom',
    label: 'Custom',
    description: 'User-defined custom extraction fields.',
    fields,
    rules: [],
  });
}
