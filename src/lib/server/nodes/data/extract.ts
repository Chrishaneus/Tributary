import type { NodeResult } from "#lib/server/engine/types.ts";
import { listOutput } from "#lib/server/nodes/data/data.ts";
import type { ExtractConfig } from "#lib/common/types";

const MAX_MATCHES = 10_000;

/** Built-in patterns. Deliberately simple: they find what people usually mean, not every edge case. */
const PATTERNS: Record<Exclude<ExtractConfig["pattern"], "custom">, RegExp> = {
  emails: /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  urls: /https?:\/\/[^\s<>"'`)\]]+[^\s<>"'`)\].,;:!?]/g,
  numbers: /-?\d+(?:[.,]\d+)*(?:\.\d+)?/g,
};

/** Finds every match in the input and outputs them as a JSON list. A custom pattern's first group is used if it has one. */
export function extractMatches(
  config: ExtractConfig,
  input: string,
): NodeResult {
  let pattern: RegExp;
  if (config.pattern === "custom") {
    try {
      pattern = new RegExp(config.regex, config.caseSensitive ? "g" : "gi");
    } catch {
      throw new Error("The regular expression is not valid.");
    }
  } else {
    pattern = PATTERNS[config.pattern];
  }

  const found: string[] = [];
  for (const [whole, group] of input.matchAll(pattern)) {
    // An empty match would otherwise repeat forever at the same spot.
    if (whole === "") {
      continue;
    }

    found.push(group ?? whole);
    if (found.length >= MAX_MATCHES) {
      break;
    }
  }

  const items = config.unique ? [...new Set(found)] : found;

  return { output: listOutput(items), meta: { matches: items.length } };
}
