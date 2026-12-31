import type { CheckedNode } from "#lib/common/nodes/specs/types.ts";
import type { ConditionConfig, FilterConfig } from "#lib/common/types.ts";
import type { Report } from "#lib/common/validation/setting-checks.ts";

/** Checks a comparison, in an If or a Filter node. */
export function checkCondition(
  config: ConditionConfig | FilterConfig,
  at: Report,
  {
    node,
    workflow,
  }: CheckedNode,
): void {
  if (config.mode === "regex") {
    try {
      new RegExp(config.value);
    } catch {
      at("error", "The regular expression is not valid.");
    }
  }

  if (config.mode === "field" && !config.field.trim()) {
    at("error", "Enter the JSON field to compare, for example urgency.");
  }

  if (!config.value) {
    at("warning", "The value to compare against is empty.");
  }

  if (!workflow.edges.some((edge) => edge.source === node.id)) {
    at(
      "warning",
      node.data.kind === "condition" ? "Neither branch is connected." : "The output isn't connected to anything.",
    );
  }
}
