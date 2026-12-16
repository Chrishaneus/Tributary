import { getPath } from "#lib/shared/json.ts";
import type { ConditionConfig } from "#lib/shared/types.ts";

/** Tests text (or one field of JSON text) the way an If node does. */
export function evaluateCondition(config: ConditionConfig, input: string): boolean {
  if (config.mode === "field") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error(
        "The input is not JSON, so the field can't be read. Set the upstream Claude node's output to JSON.",
      );
    }
    const value = getPath(parsed, config.field);
    const actual =
      value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return config.caseSensitive ? actual === config.value : actual.toLowerCase() === config.value.toLowerCase();
  }
  const haystack = config.caseSensitive ? input : input.toLowerCase();
  const needle = config.caseSensitive ? config.value : config.value.toLowerCase();
  switch (config.mode) {
    case "contains":
      return haystack.includes(needle);
    case "equals":
      return haystack.trim() === needle.trim();
    case "regex":
      return new RegExp(config.value, config.caseSensitive ? "" : "i").test(input);
  }
}
