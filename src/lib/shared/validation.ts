import { topologicalOrder, WorkflowLoopError } from "#lib/shared/graph.ts";
import { checkNodeSettings, checkNodeWiring } from "#lib/shared/validation/node-checks.ts";
import type { Workflow } from "#lib/shared/types.ts";

export interface Issue {
  /** The node the problem is on; absent for problems with the workflow as a whole. */
  nodeId?: string;
  /** Errors stop a run from starting; warnings don't. */
  severity: "error" | "warning";
  message: string;
}

/** Finds problems that would make a run fail or behave unexpectedly, before it starts. */
export function validateWorkflow(workflow: Pick<Workflow, "nodes" | "edges">): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();

  if (workflow.nodes.length === 0) {
    return [{ severity: "error", message: "The workflow is empty. Add a trigger to start." }];
  }

  for (const node of workflow.nodes) {
    if (ids.has(node.id))
      issues.push({ nodeId: node.id, severity: "error", message: `Two nodes share the id "${node.id}".` });
    ids.add(node.id);
  }

  for (const edge of workflow.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({ severity: "error", message: "A connection points to a node that no longer exists." });
    }
  }

  try {
    topologicalOrder(workflow);
  } catch (err) {
    if (err instanceof WorkflowLoopError) issues.push({ severity: "error", message: err.message });
    else throw err;
  }

  if (!workflow.nodes.some((n) => n.data.kind === "trigger")) {
    issues.push({ severity: "warning", message: "There is no trigger, so no node receives the run input." });
  }

  for (const node of workflow.nodes) {
    const { data } = node;
    const at = (severity: Issue["severity"], message: string) => issues.push({ nodeId: node.id, severity, message });

    checkNodeWiring(node, workflow, ids, at);
    checkNodeSettings(node, workflow, at);
  }

  return issues;
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.severity === "error");
