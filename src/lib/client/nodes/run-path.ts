import { branchesOf } from "#lib/common/nodes/branches.ts";
import { ERROR_BRANCH } from "#lib/common/constants/branches.ts";
import type { NodeStatus, WorkflowNodeData } from "#lib/common/types.ts";

/**
 * What a connection did in the run on the canvas (live, or a past one from history):
 * - idle: no run to show, or the run hasn't got there yet;
 * - flowing: data went down it and the node it feeds is working on it now;
 * - taken: data went down it;
 * - untaken: its node finished, failed or was skipped without passing data down it.
 */
export type EdgeRunState = "idle" | "flowing" | "taken" | "untaken";

/** What the run says about one node; see NodeRunState. */
export interface NodeRun {
  status: NodeStatus;
  /** The output the node passed its data down, when it reported one. */
  branch?: string;
}

/**
 * Works out a connection's state from the run states of the nodes at its ends. Mirrors how the engine
 * picks the connections that pass data on (see runWorkflow).
 */
export function edgeRunState({
  sourceHandle,
  sourceData,
  source,
  target,
}: {
  sourceHandle?: string | null;
  sourceData?: WorkflowNodeData;
  source?: NodeRun;
  target?: NodeRun;
}): EdgeRunState {
  if (
    !source ||
    source.status === "pending" ||
    source.status === "running" ||
    source.status === "waiting"
  ) {
    return "idle";
  }

  if (source.status === "skipped") {
    return "untaken";
  }

  // A failure only goes on down the error branch, and then the run reports that branch.
  if (source.status === "error" && source.branch !== ERROR_BRANCH) {
    return "untaken";
  }

  const handle = sourceHandle ?? null;
  let taken: boolean;
  if (source.branch !== undefined) {
    taken = handle === source.branch;
  } else if (
    handle === ERROR_BRANCH ||
    (sourceData && branchesOf(sourceData))
  ) {
    // A run recorded before branches were reported: judge by whether the node it feeds ran.
    taken = target !== undefined && target.status !== "pending" && target.status !== "skipped";
  } else {
    taken = true;
  }

  if (!taken) {
    return "untaken";
  }

  return target?.status === "running" || target?.status === "waiting" ? "flowing" : "taken";
}
