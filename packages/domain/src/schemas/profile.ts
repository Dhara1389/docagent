import { z } from 'zod';

export const FieldTypeSchema = z.enum(['string', 'number', 'date', 'boolean', 'array']);
type FieldTypeValue = z.infer<typeof FieldTypeSchema>;

export const SNAKE_CASE_KEY_REGEX = /^[a-z][a-z0-9_]{0,39}$/;
export const KEBAB_CASE_ID_REGEX = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

interface FieldDefinitionShape {
  key: string;
  label?: string;
  type: FieldTypeValue;
  required?: boolean;
  description?: string;
  itemFields?: FieldDefinitionShape[];
  itemRules?: string[];
}

function collectDuplicateKeys(fields: readonly FieldDefinitionShape[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const field of fields) {
    if (seen.has(field.key)) {
      duplicates.add(field.key);
    }
    seen.add(field.key);
  }
  return [...duplicates];
}

export const FieldDefinitionSchema: z.ZodType<FieldDefinitionShape> = z.lazy(() =>
  z
    .object({
      key: z
        .string()
        .regex(
          SNAKE_CASE_KEY_REGEX,
          'Field key must be snake_case (lowercase letters, digits, underscores, max 40 chars)',
        ),
      label: z.string().trim().min(1).max(80).optional(),
      type: FieldTypeSchema,
      required: z.boolean().optional(),
      description: z.string().trim().max(200).optional(),
      itemFields: z.array(FieldDefinitionSchema).optional(),
      itemRules: z.array(z.string()).optional(),
    })
    .superRefine((field, ctx) => {
      if (field.type !== 'array') {
        if (field.itemFields !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['itemFields'],
            message: `Field "${field.key}" cannot define itemFields unless type is "array"`,
          });
        }
        if (field.itemRules !== undefined) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['itemRules'],
            message: `Field "${field.key}" cannot define itemRules unless type is "array"`,
          });
        }
        return;
      }

      if (!field.itemFields || field.itemFields.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['itemFields'],
          message: `Array field "${field.key}" must define at least one itemField`,
        });
        return;
      }

      for (const [index, itemField] of field.itemFields.entries()) {
        if (itemField.type === 'array') {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['itemFields', index, 'type'],
            message: `Nested arrays are not allowed (in "${field.key}.${itemField.key}")`,
          });
        }
      }

      const duplicates = collectDuplicateKeys(field.itemFields);
      if (duplicates.length > 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['itemFields'],
          message: `Duplicate itemField keys in "${field.key}": ${duplicates.join(', ')}`,
        });
      }
    }),
);

export const ProfileSchema = z
  .object({
    id: z
      .string()
      .regex(KEBAB_CASE_ID_REGEX, 'Profile id must be kebab-case (e.g. "delivery-note")'),
    label: z.string().trim().min(1),
    description: z.string().trim().max(300).optional(),
    fields: z.array(FieldDefinitionSchema).min(1).max(40),
    rules: z.array(z.string()).default([]),
    hints: z.string().optional(),
  })
  .superRefine((profile, ctx) => {
    const duplicates = collectDuplicateKeys(profile.fields);
    if (duplicates.length > 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['fields'],
        message: `Duplicate field keys in profile "${profile.id}": ${duplicates.join(', ')}`,
      });
    }
  });

export const ProfileSummarySchema = z.object({
  id: z.string().regex(KEBAB_CASE_ID_REGEX),
  label: z.string().trim().min(1),
  description: z.string().trim().max(300).optional(),
  fieldCount: z.number().int().min(1).max(40),
});
