// Test helpers for the editor: nodes on the canvas, and workflows to open.
import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
import { type FlowNode, makeNode } from "#lib/client/nodes";
import type {
  NodeConfigMap,
  NodeKind,
  Workflow,
} from "#lib/common/types";

/** A node on the canvas with the default settings of its kind and these changes. */
export function flowNode<K extends NodeKind>(
  id: string,
  kind: K,
  {
    x = 0,
    y = 0,
    config = {},
  }: {
    x?: number;
    y?: number;
    config?: Partial<NodeConfigMap[K]>;
  } = {},
): FlowNode {
  const node = makeNode(kind, {
    x,
    y,
  });

  return { ...node, id, data: { ...node.data, config: { ...node.data.config, ...config } } } as FlowNode;
}

/** The workflow a new editor starts with, under another name. */
export const namedWorkflow = (
  name: string,
  updatedAt?: string,
): Workflow => ({ ...starterWorkflow(), name, ...(updatedAt ? { updatedAt } : {}) });
