import type { WorkflowNodeData } from "#lib/common/types.ts";

/** One output of a branching node: the handle id connections attach to, and its label on the canvas. */
export interface Branch {
  id: string;
  label: string;
}

/** Handle id of a Switch case. Cases are identified by their value, so reordering keeps connections. */
export const caseHandle = (value: string) => `case:${value}`;
export const DEFAULT_BRANCH = "default";

/** Handle id of a Classify category, and the branch taken when no category fits. */
export const categoryHandle = (name: string) => `category:${name}`;
export const OTHER_CATEGORY = "other";

/**
 * The branch outputs of a node, or null for nodes with a single output. Only the branch a run takes
 * passes data on; the nodes on the others are skipped.
 */
export function branchesOf(data: WorkflowNodeData): Branch[] | null {
  switch (data.kind) {
    case "condition":
      return [
        { id: "true", label: "true" },
        { id: "false", label: "false" },
      ];
    case "switch":
      return [
        ...data.config.cases.map((value) => ({ id: caseHandle(value), label: value || "(empty)" })),
        { id: DEFAULT_BRANCH, label: "default" },
      ];
    case "classify":
      return [
        ...data.config.categories.map((name) => ({ id: categoryHandle(name), label: name || "(empty)" })),
        { id: OTHER_CATEGORY, label: OTHER_CATEGORY },
      ];
    case "approval":
      return [
        { id: "approved", label: "approved" },
        { id: "rejected", label: "rejected" },
      ];
    default:
      return null;
  }
}
