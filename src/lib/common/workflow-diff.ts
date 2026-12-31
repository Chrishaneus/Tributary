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
  for (const [id, n] of next) {
    const o = old.get(id);
    if (!o) continue;

    const what: string[] = [];
    if (o.data.kind !== n.data.kind) what.push(`kind (${o.data.kind} → ${n.data.kind})`);
    if (o.data.label !== n.data.label) what.push(`name (was "${o.data.label}")`);
    if (Boolean(o.data.errorBranch) !== Boolean(n.data.errorBranch)) what.push("error branch");

    const oc = o.data.config as unknown as Record<string, unknown>;
    const nc = n.data.config as unknown as Record<string, unknown>;
    for (const key of new Set([...Object.keys(oc), ...Object.keys(nc)])) {
      if (JSON.stringify(oc[key]) !== JSON.stringify(nc[key])) what.push(key);
    }

    if (what.length) changed.push({ label: n.data.label, what });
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
export const changesSomething = (d: WorkflowDiff) =>
  Boolean(d.renamed) ||
  d.describedDifferently ||
  d.added.length > 0 ||
  d.removed.length > 0 ||
  d.changed.length > 0 ||
  d.connections.added + d.connections.removed > 0;
