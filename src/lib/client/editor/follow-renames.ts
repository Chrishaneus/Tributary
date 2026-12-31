// When a node is renamed, the {{inputs.<name>}} placeholders that named it, in the nodes it's connected
// into, follow the new name.

interface RenamableNode {
  id: string;
  data: {
    label: string;
    config: unknown;
  };
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** A config with `{{inputs.<from>}}` (any case, any spacing) replaced by `{{inputs.<to>}}` in its text settings. */
function renameIn(
  config: unknown,
  from: string,
  to: string,
): {
  config: unknown;
  changed: boolean;
} {
  const pattern = new RegExp(`\\{\\{\\s*inputs\\.\\s*${escapeRegex(from.trim())}\\s*\\}\\}`, "gi");
  let changed = false;

  const visit = (value: unknown): unknown => {
    if (typeof value === "string") {
      const next = value.replace(pattern, `{{inputs.${to.trim()}}}`);
      if (next !== value) {
        changed = true;
      }

      return next;
    }

    if (Array.isArray(value)) {
      return value.map(visit);
    }

    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, visit(value)]));
    }

    return value;
  };

  const next = visit(config);

  return { config: changed ? next : config, changed };
}

/**
 * Each node's name, to pass to followRenames next time. An emptied name (while typing a new one) keeps the
 * one before, so placeholders follow the new name.
 */
export function knownLabels(
  nodes: RenamableNode[],
  previous?: Map<string, string>,
): Map<string, string> {
  return new Map(
    nodes.map((node) => [node.id, node.data.label.trim() ? node.data.label : (previous?.get(node.id) ?? "")]),
  );
}

/**
 * The nodes with placeholders following renames since `previous` (each node's last known label), or null
 * when nothing needs to change. Only nodes connected straight from the renamed one are touched.
 */
export function followRenames<N extends RenamableNode>(
  nodes: N[],
  edges: {
    source: string;
    target: string;
  }[],
  previous: Map<string, string>,
): N[] | null {
  let result: N[] | null = null;
  for (const node of nodes) {
    const before = previous.get(node.id);
    const after = node.data.label;
    if (
      before === undefined ||
      before.trim() === after.trim() ||
      !before.trim() ||
      !after.trim() ||
      /[{}]/.test(after)
    ) {
      continue;
    }

    const targets = new Set(edges.filter((edge) => edge.source === node.id).map((edge) => edge.target));
    for (const target of targets) {
      const list: N[] = result ?? nodes;
      const index = list.findIndex((node) => node.id === target);
      if (index === -1) {
        continue;
      }

      const { config, changed } = renameIn(list[index].data.config, before, after);
      if (!changed) {
        continue;
      }

      result = list.map((node, i) => (i === index ? ({ ...node, data: { ...node.data, config } } as N) : node));
    }
  }

  return result;
}
