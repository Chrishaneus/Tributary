import { waitForApproval } from "#lib/server/engine/approvals.ts";
import type { NodeRun } from "#lib/server/node-runners/types.ts";

/** Asks a person to approve something, and waits for the answer. */
export function askPerson(
  run: NodeRun,
  message: string,
  timeoutMinutes: number,
) {
  const { node, context, signal } = run;
  const request = {
    workflowId: context.workflow.id,
    workflowName: context.workflow.name,
    nodeId: node.id,
    nodeLabel: node.data.label,
    message,
  };

  return waitForApproval({
    details: request,
    timeoutMinutes,
    signal,
    onWaiting: (approvalId) =>
      context.emit({
        type: "node-waiting",
        nodeId: node.id,
        approvalId,
        message,
      }),
  });
}
