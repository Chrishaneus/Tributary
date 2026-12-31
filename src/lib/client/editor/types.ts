import type { Edge } from "@xyflow/svelte";
import type { FlowNode } from "#lib/client/types.ts";

export interface Graph {
  nodes: FlowNode[];
  edges: Edge[];
}

export type Alignment = "left" | "middle" | "top";
