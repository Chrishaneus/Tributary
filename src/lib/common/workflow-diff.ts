import type { Workflow } from "#lib/common/types.ts";

type Shape = Pick<Workflow, "name" | "description" | "nodes" | "edges">;

export interface WorkflowDiff {
  renamed?: {
    from: string;
    to: string;
  };
  describedDifferently: boolean;
  /** Labels of the nodes added and removed. */
  added: string[];
  removed: string[];
  /** Nodes kept but changed: the label, and what changed (settings by name). */
  changed: {
    label: string;
    what: string[];
  }[];
  connections: {
    added: number;
    removed: number;
  };
}

const edgeKey = (e: Workflow["edges"][number]) => `${e.source}|${e.sourceHandle ?? ""}|${e.target}`;

/** What a change to a workflow adds, removes and changes, for showing before it's applied. Nodes match by id. */
export function workflowDiff(before: Shape, after: Shape): WorkflowDiff {
  const old = new Map(before.nodes.map((n) => [n.id, n]));
  const next = new Map(after.nodes.map((n) => [n.id, n]));
  const changed: WorkflowDiff["changed"] = [];
  for (const [id, node] of next) {
    const previous = old.get(id);
    if (!previous) continue;

    const what: string[] = [];
    if (previous.data.kind !== node.data.kind) what.push(`kind (${previous.data.kind} → ${node.data.kind})`);
    if (previous.data.label !== node.data.label) what.push(`name (was "${previous.data.label}")`);
    if (Boolean(previous.data.errorBranch) !== Boolean(node.data.errorBranch)) what.push("error branch");

    const oldConfig = previous.data.config as unknown as Record<string, unknown>;
    const newConfig = node.data.config as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(oldConfig), ...Object.keys(newConfig)])) {
      if (JSON.stringify(oldConfig[key]) !== JSON.stringify(newConfig[key])) what.push(key);
    }

    if (what.length) changed.push({ label: node.data.label, what });
  }

  const oldEdges = new Set(before.edges.map(edgeKey));
  const newEdges = new Set(after.edges.map(edgeKey));
  return {
    ...(before.name !== after.name ? { renamed: { from: before.name, to: after.name } } : {}),
    describedDifferently: before.description.trim() !== after.description.trim(),
    added: after.nodes.filter((n) => !old.has(n.id)).map((n) => n.data.label),
    removed: before.nodes.filter((n) => !next.has(n.id)).map((n) => n.data.label),
    changed,
    connections: {
      added: [...newEdges].filter((k) => !oldEdges.has(k)).length,
      removed: [...oldEdges].filter((k) => !newEdges.has(k)).length,
    },
  };
}

/** Whether a diff changes anything. */
export const changesSomething = (diff: WorkflowDiff) =>
  Boolean(diff.renamed) ||
  diff.describedDifferently ||
  diff.added.length > 0 ||
  diff.removed.length > 0 ||
  diff.changed.length > 0 ||
  diff.connections.added + diff.connections.removed > 0;
