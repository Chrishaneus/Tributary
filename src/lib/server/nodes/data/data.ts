import type { NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import { evaluateCondition } from "#lib/server/nodes/logic/condition.ts";
import { getPath } from "#lib/common/json.ts";
import type {
  FilterConfig,
  JsonConfig,
  MergeConfig,
  SplitConfig,
} from "#lib/common/types";

// List and JSON nodes: Split, Filter, JSON and Merge.

/** Keeps the items of a JSON list that pass (or fail) the If-node test in `config`. */
/** Parses a node's input as a JSON list, or explains what the node needs. */
export function parseList(
  input: string,
  nodeName: string,
): unknown[] {
  let items: unknown;
  try {
    items = JSON.parse(input);
  } catch {
    throw new Error(`${nodeName} needs a JSON list as input. Put a Split node before it.`);
  }

  if (!Array.isArray(items)) {
    throw new Error(`${nodeName} needs a JSON list as input, not a single value.`);
  }

  return items;
}

/** Formats a node's list output. */
export const listOutput = (items: unknown[]) => JSON.stringify(items, null, 2);

export function filterItems(
  config: FilterConfig,
  input: string,
): NodeResult {
  const items = parseList(input, "Filter");
  const kept = items.filter((item) => {
    // Text items are tested as text; objects as JSON, so "JSON field" mode can read their fields.
    const passed = evaluateCondition(config, typeof item === "string" ? item : JSON.stringify(item));
    return config.keep === "matching" ? passed : !passed;
  });

  return { output: JSON.stringify(kept, null, 2), meta: { kept: kept.length, total: items.length } };
}

/** JSON outputs go in as values, everything else as text. */
function asValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Combines a node's inputs into one output. Names that repeat get " (2)", " (3)" and so on. */
export function mergeInputs(
  config: MergeConfig,
  inputs: NodeInput[],
): NodeResult {
  switch (config.mode) {
    case "text":
      return { output: inputs.map((item) => item.output).join(config.separator) };
    case "list":
      return {
        output: JSON.stringify(
          inputs.map((item) => asValue(item.output)),
          null,
          2,
        ),
      };
    case "object": {
      const merged: Record<string, unknown> = {};
      for (const input of inputs) {
        let key = input.label;
        for (let suffix = 2; key in merged; suffix++) {
          key = `${input.label} (${suffix})`;
        }

        merged[key] = asValue(input.output);
      }

      return { output: JSON.stringify(merged, null, 2) };
    }
  }
}

/** Turns text into a JSON list of items. Blank items are dropped and whitespace is trimmed. */
export function splitItems(
  config: SplitConfig,
  input: string,
): NodeResult {
  let items: unknown[];
  if (config.mode === "json") {
    try {
      items = JSON.parse(input);
    } catch {
      throw new Error("The input is not valid JSON.");
    }

    if (!Array.isArray(items)) {
      throw new Error("The input is JSON but not a list.");
    }
  } else {
    const parts = config.mode === "lines" ? input.split(/\r?\n/) : input.split(config.separator);
    items = parts.map((part) => part.trim()).filter(Boolean);
  }

  return { output: JSON.stringify(items), meta: { items: items.length } };
}

/** Parses JSON input and returns one field. Text values come out as plain text, others as JSON. */
export function pickJson(
  config: JsonConfig,
  input: string,
): NodeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error("The input is not valid JSON.");
  }

  const value = getPath(parsed, config.path);
  if (value === undefined) {
    throw new Error(`The input has no field "${config.path}".`);
  }

  if (typeof value === "string") {
    return { output: value };
  }

  return { output: JSON.stringify(value, null, config.pretty ? 2 : undefined) };
}
