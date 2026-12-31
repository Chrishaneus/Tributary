import type { Issue, ModelCheckOptions, Workflow } from "#lib/common/types.ts";
import { topologicalOrder, WorkflowLoopError } from "#lib/common/nodes/graph.ts";
import { checkNodeSettings } from "#lib/common/nodes/specs/index.ts";
import { checkNodeWiring } from "#lib/common/nodes/node-checks.ts";
import { checkModels } from "#lib/common/validation/model-checks.ts";

/**
 * Finds problems that would make a run fail or behave unexpectedly, before it starts. With `models`,
 * also checks the models nodes use against the list on offer.
 */
export function validateWorkflow(
  workflow: Pick<Workflow, "nodes" | "edges" | "defaultModel">,
  models?: ModelCheckOptions,
): Issue[] {
  const issues: Issue[] = [];
  const ids = new Set<string>();

  if (workflow.nodes.length === 0) {
    return [{ severity: "error", message: "The workflow is empty. Add a trigger to start." }];
  }

  for (const node of workflow.nodes) {
    if (ids.has(node.id)) {
      issues.push({
        nodeId: node.id,
        severity: "error",
        message: `Two nodes share the id "${node.id}".`,
      });
    }

    ids.add(node.id);
  }

  for (const edge of workflow.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      issues.push({
        severity: "error",
        message: "A connection points to a node that no longer exists.",
      });
    }
  }

  try {
    topologicalOrder(workflow);
  } catch (error) {
    if (error instanceof WorkflowLoopError) {
      issues.push({
        severity: "error",
        message: error.message,
      });
    } else {
      throw error;
    }
  }

  if (!workflow.nodes.some((node) => node.data.kind === "trigger")) {
    issues.push({
      severity: "warning",
      message: "There is no trigger, so no node receives the run input.",
    });
  }

  for (const node of workflow.nodes) {
    const at = (
      severity: Issue["severity"],
      message: string,
    ) =>
      issues.push({
        nodeId: node.id,
        severity,
        message,
      });

    checkNodeWiring({
      node,
      workflow,
      ids,
      at,
    });
    checkNodeSettings(
      {
        node,
        workflow,
      },
      at,
    );
  }

  if (models) {
    checkModels(workflow, models, issues);
  }

  return issues;
}

export const hasErrors = (issues: Issue[]) => issues.some((issue) => issue.severity === "error");
