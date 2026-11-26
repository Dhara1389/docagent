import {
  ProfileSchema,
  ProfileSummarySchema,
  type FieldDefinition,
  type Profile,
  type ProfileSummary,
} from '@docagent/domain';
import contractJson from './contract.json' with { type: 'json' };
import deliveryNoteJson from './delivery-note.json' with { type: 'json' };
import invoiceJson from './invoice.json' with { type: 'json' };
import { compileRule, referencedPaths, RuleSyntaxError } from './rules.js';

function validateProfileRulePaths(profile: Profile): void {
  const topLevelFields = new Map<string, FieldDefinition>();
  for (const field of profile.fields) {
    topLevelFields.set(field.key, field);
  }

  for (const ruleExpr of profile.rules) {
    let compiled;
    try {
      compiled = compileRule(ruleExpr);
    } catch (error) {
      const reason = error instanceof RuleSyntaxError ? error.message : String(error);
      throw new Error(`Invalid rule in profile "${profile.id}" ("${ruleExpr}"): ${reason}`, {
        cause: error,
      });
    }

    for (const path of referencedPaths(compiled)) {
      const segments = path.split('.');
      const rootKey = segments[0]!;
      const rootField = topLevelFields.get(rootKey);

      if (!rootField) {
        throw new Error(
          `Invalid rule in profile "${profile.id}" ("${ruleExpr}"): unknown field "${rootKey}"`,
        );
      }

      if (segments.length === 1) {
        continue;
      }

      if (segments.length > 2 || rootField.type !== 'array') {
        throw new Error(
          `Invalid rule in profile "${profile.id}" ("${ruleExpr}"): invalid field path "${path}"`,
        );
      }

      const itemKey = segments[1]!;
      const hasItemField = (rootField.itemFields ?? []).some((item) => item.key === itemKey);
      if (!hasItemField) {
        throw new Error(
          `Invalid rule in profile "${profile.id}" ("${ruleExpr}"): unknown item field "${path}"`,
        );
      }
    }
  }

  for (const field of profile.fields) {
    if (field.type !== 'array' || !field.itemRules || field.itemRules.length === 0) {
      continue;
    }

    const itemFieldKeys = new Set((field.itemFields ?? []).map((item) => item.key));
    for (const ruleExpr of field.itemRules) {
      let compiled;
      try {
        compiled = compileRule(ruleExpr);
      } catch (error) {
        const reason = error instanceof RuleSyntaxError ? error.message : String(error);
        throw new Error(
          `Invalid itemRule in profile "${profile.id}.${field.key}" ("${ruleExpr}"): ${reason}`,
          { cause: error },
        );
      }

      for (const path of referencedPaths(compiled)) {
        if (path.includes('.') || !itemFieldKeys.has(path)) {
          throw new Error(
            `Invalid itemRule in profile "${profile.id}.${field.key}" ("${ruleExpr}"): unknown item field "${path}"`,
          );
        }
      }
    }
  }
}

export function validateProfileDefinition(rawProfile: unknown): Profile {
  const parsed = ProfileSchema.safeParse(rawProfile);
  if (!parsed.success) {
    const rawId =
      typeof rawProfile === 'object' && rawProfile !== null && 'id' in rawProfile
        ? String((rawProfile as { id: unknown }).id)
        : 'unknown';
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid profile "${rawId}": ${details}`);
  }

  validateProfileRulePaths(parsed.data);
  return parsed.data;
}

export function loadProfilesFromList(rawProfiles: readonly unknown[]): Profile[] {
  const seenIds = new Set<string>();
  const profiles: Profile[] = [];

  for (const rawProfile of rawProfiles) {
    const profile = validateProfileDefinition(rawProfile);
    if (seenIds.has(profile.id)) {
      throw new Error(`Duplicate profile id "${profile.id}"`);
    }
    seenIds.add(profile.id);
    profiles.push(profile);
  }

  return profiles;
}

let cachedProfiles: Map<string, Profile> | null = null;

export function loadProfiles(): Profile[] {
  if (!cachedProfiles) {
    const loaded = loadProfilesFromList([invoiceJson, contractJson, deliveryNoteJson]);
    cachedProfiles = new Map(loaded.map((profile) => [profile.id, profile]));
  }
  return [...cachedProfiles.values()];
}

export function getProfile(id: string): Profile | undefined {
  if (!cachedProfiles) {
    loadProfiles();
  }
  return cachedProfiles?.get(id);
}

export function listProfiles(): ProfileSummary[] {
  return loadProfiles().map((profile) =>
    ProfileSummarySchema.parse({
      id: profile.id,
      label: profile.label,
      ...(profile.description !== undefined ? { description: profile.description } : {}),
      fieldCount: profile.fields.length,
    }),
  );
}
