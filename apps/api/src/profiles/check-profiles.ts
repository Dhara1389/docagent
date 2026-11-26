import { loadProfiles } from './loader.js';

function main(): void {
  try {
    const profiles = loadProfiles();
    for (const profile of profiles) {
      const itemRuleCount = profile.fields.reduce(
        (sum, field) => sum + (field.itemRules?.length ?? 0),
        0,
      );
      const totalRules = profile.rules.length + itemRuleCount;
      console.log(
        `${profile.id}: ${profile.fields.length} fields, ${totalRules} rules (${profile.rules.length} profile, ${itemRuleCount} item)`,
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Error loading profiles: ${message}`);
    process.exit(1);
  }
}

main();
