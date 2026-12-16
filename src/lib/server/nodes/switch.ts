import { caseHandle, DEFAULT_BRANCH } from "#lib/common/branches.ts";
import { getPath } from "#lib/common/json.ts";
import type { SwitchConfig } from "#lib/common/types.ts";

/** The value a Switch compares: the input text, or one field of JSON input. */
function valueOf(config: SwitchConfig, input: string): string {
  if (!config.field.trim()) return input.trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error("The input is not JSON, so the field can't be read. Clear the field to compare the whole input.");
  }
  const value = getPath(parsed, config.field.trim());
  if (value === undefined || value === null) return "";
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

/** Picks the branch for the input: the first case that matches, or the default branch. */
export function chooseBranch(config: SwitchConfig, input: string): { branch: string; matched: string | null } {
  const fold = (text: string) => (config.caseSensitive ? text : text.toLowerCase());
  const value = fold(valueOf(config, input));
  const matched = config.cases.find((c) =>
    config.mode === "equals" ? value === fold(c.trim()) : value.includes(fold(c)),
  );
  return matched === undefined ? { branch: DEFAULT_BRANCH, matched: null } : { branch: caseHandle(matched), matched };
}
