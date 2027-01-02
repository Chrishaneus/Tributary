import { DEFAULT_BRANCH, OTHER_CATEGORY } from "#lib/common/constants";
import type {
  Branch,
  FailureChoice,
  WorkflowNodeData,
} from "#lib/common/types";

/** Handle id of a Switch case. Cases are identified by their value, so reordering keeps connections. */
export const caseHandle = (value: string) => `case:${value}`;

/** Handle id of a Classify category. */
export const categoryHandle = (name: string) => `category:${name}`;

/** Whether a node's settings can say what happens when it fails: every node's but the trigger's and Output's. */
export const canHandleFailure = (data: WorkflowNodeData) => data.kind !== "trigger" && data.kind !== "output";

export const hasErrorBranch = (data: WorkflowNodeData) => data.errorBranch === true && canHandleFailure(data);

/**
 * Whether a node can hand on its error as its output. One that picks a branch can't: a failure picks none, and an
 * approval that ran out of time must not count as approved.
 */
export const canGoOnAfterFailure = (data: WorkflowNodeData) => canHandleFailure(data) && !branchesOf(data);

export const goesOnAfterFailure = (data: WorkflowNodeData) =>
  data.goOnAfterFailure === true && !hasErrorBranch(data) && canGoOnAfterFailure(data);

export function failureChoice(data: WorkflowNodeData): FailureChoice {
  if (hasErrorBranch(data)) {
    return "branch";
  }

  return goesOnAfterFailure(data) ? "go-on" : "stop";
}

/** The node's data with another choice for when it fails. */
export const withFailureChoice = (
  data: WorkflowNodeData,
  choice: FailureChoice,
): WorkflowNodeData => ({
  ...data,
  errorBranch: choice === "branch" || undefined,
  goOnAfterFailure: choice === "go-on" || undefined,
});

/** The choices a node has for when it fails, with their labels. */
export const failureChoices = (
  data: WorkflowNodeData,
): {
  value: FailureChoice;
  label: string;
}[] => [
  { value: "stop", label: "Stop the run" },
  ...(canGoOnAfterFailure(data) ? [{ value: "go-on" as const, label: "Go on with the error as its output" }] : []),
  { value: "branch", label: "Go down an error branch" },
];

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
