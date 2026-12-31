import type { Point } from "#lib/common/types.ts";
import type { Edge } from "@xyflow/svelte";
import type { FlowNode, Clip } from "#lib/client/nodes/types.ts";
import { copyNodes, pasteClip } from "#lib/client/nodes/node-factory.ts";

/** Copied nodes, kept in the page. Each paste lands a little further down and to the right. */
export class NodeClipboard {
  #clip: Clip | null = null;
  #pastes = 0;

  /** Copies the given nodes and the connections between them. Returns how many nodes were copied. */
  copy(
    nodes: FlowNode[],
    edges: Edge[],
    ids: Set<string>,
  ): number {
    if (ids.size === 0) {
      return 0;
    }

    this.#clip = copyNodes(nodes, edges, ids);
    this.#pastes = 0;
    return ids.size;
  }

  /** Whether there's anything to paste. */
  get hasClip(): boolean {
    return this.#clip !== null;
  }

  /**
   * A fresh copy to add to the canvas, or null when nothing was copied. It goes at `at` (its top-left
   * node there) or, without one, a little further down and to the right at each paste.
   */
  paste(at?: Point): Clip | null {
    if (!this.#clip) {
      return null;
    }

    if (!at) {
      this.#pastes++;
      return pasteClip(this.#clip, 40 * this.#pastes);
    }

    const clip = pasteClip(this.#clip, 0);
    const left = Math.min(...clip.nodes.map((node) => node.position.x));
    const top = Math.min(...clip.nodes.map((node) => node.position.y));
    for (const node of clip.nodes) {
      node.position = { x: node.position.x - left + at.x, y: node.position.y - top + at.y };
    }

    return clip;
  }
}
