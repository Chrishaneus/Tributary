import type { FlowNode } from "#lib/client/nodes/types.ts";
import type { WorkflowMeta } from "#lib/client/types.ts";
import { makeNode, shortId } from "#lib/client/nodes/node-factory.ts";
import type { Edge } from "@xyflow/svelte";
import type { Workflow, WorkflowEdge, WorkflowNode } from "#lib/common/types.ts";

export const newWorkflowId = () => `wf-${Date.now().toString(36)}${shortId()}`;

/** A new workflow starts as: trigger → Claude → output. */
export function starterWorkflow(): Workflow {
  const trigger = makeNode("trigger", {
    x: 0,
    y: 0,
  });
  const claude = makeNode("claude", {
    x: 280,
    y: 0,
  });
  const output = makeNode("output", {
    x: 560,
    y: 0,
  });

  return {
    id: newWorkflowId(),
    name: "Untitled workflow",
    description: "",
    nodes: [trigger, claude, output] as WorkflowNode[],
    edges: [
      { id: `e-${shortId()}`, source: trigger.id, target: claude.id },
      { id: `e-${shortId()}`, source: claude.id, target: output.id },
    ],
  };
}

/** Builds a plain Workflow from the editor's state, dropping canvas-only fields such as `selected`. */
export function toWorkflow(
  meta: WorkflowMeta,
  nodes: FlowNode[],
  edges: Edge[],
): Workflow {
  // An empty default model is the same as none, and isn't stored.
  const { defaultModel, ...rest } = meta;
  return {
    ...rest,
    ...(defaultModel?.trim() ? { defaultModel: defaultModel.trim() } : {}),
    nodes: nodes.map(({ id, position, data }) => ({ id, type: "workflow", position, data })) as WorkflowNode[],
    edges: edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
    })) as WorkflowEdge[],
  };
}
