import type { Edge } from "@xyflow/svelte";
import type { FlowNode } from "#lib/client/flow.ts";
import { copyNodes, pasteClip, type Clip } from "#lib/client/workflow-factory.ts";

/** Copied nodes, kept in the page. Each paste lands a little further down and to the right. */
export class NodeClipboard {
  #clip: Clip | null = null;
  #pastes = 0;

  /** Copies the given nodes and the connections between them. Returns how many nodes were copied. */
  copy(nodes: FlowNode[], edges: Edge[], ids: Set<string>): number {
    if (ids.size === 0) return 0;
    this.#clip = copyNodes(nodes, edges, ids);
    this.#pastes = 0;
    return ids.size;
  }

  /** A fresh copy to add to the canvas, or null when nothing was copied. */
  paste(): Clip | null {
    if (!this.#clip) return null;
    this.#pastes++;
    return pasteClip(this.#clip, 40 * this.#pastes);
  }
}
