import { caseHandle } from "#lib/common/nodes/branches.ts";
import { DEFAULT_BRANCH } from "#lib/common/constants/branches.ts";
import { getPath, valueAsText } from "#lib/common/json.ts";
import type { SwitchConfig } from "#lib/common/types.ts";

/** The value a Switch compares: the input text, or one field of JSON input. */
function valueOf(
  config: SwitchConfig,
  input: string,
): string {
  if (!config.field.trim()) {
    return input.trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error("The input is not JSON, so the field can't be read. Clear the field to compare the whole input.");
  }

  return valueAsText(getPath(parsed, config.field.trim()));
}

/** Picks the branch for the input: the first case that matches, or the default branch. */
export function chooseBranch(
  config: SwitchConfig,
  input: string,
): {
  branch: string;
  matched: string | null;
} {
  const fold = (text: string) => (config.caseSensitive ? text : text.toLowerCase());
  const value = fold(valueOf(config, input));
  const matched = config.cases.find((candidate) =>
    config.mode === "equals" ? value === fold(candidate.trim()) : value.includes(fold(candidate)),
  );

  return matched === undefined ? { branch: DEFAULT_BRANCH, matched: null } : { branch: caseHandle(matched), matched };
}
