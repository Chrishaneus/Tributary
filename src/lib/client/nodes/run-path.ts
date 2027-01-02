import type { EdgeRunState, NodeRun } from "#lib/client/nodes/types.ts";
import { branchesOf } from "#lib/common/nodes";
import { ERROR_BRANCH } from "#lib/common/constants";
import type { WorkflowNodeData } from "#lib/common/types";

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

  // A failure only goes on down the error branch, which the run then reports, or as the node's output.
  if (
    source.status === "error" &&
    source.branch !== ERROR_BRANCH &&
    !source.wentOn
  ) {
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
