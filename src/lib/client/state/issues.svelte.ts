import type { Issue } from "#lib/common/types";

const sameIssues = (
  first: Issue[] | undefined,
  second: Issue[],
) =>
  first?.length === second.length &&
  second.every((issue, i) => issue.severity === first[i].severity && issue.message === first[i].message);

/** Current problems per node id, shown as markers on the canvas. Updated by the editor. */
export const nodeIssues: Record<string, Issue[]> = $state({});

export function setNodeIssues(issues: Issue[]): void {
  const grouped: Record<string, Issue[]> = {};
  for (const issue of issues) {
    if (issue.nodeId) {
      (grouped[issue.nodeId] ??= []).push(issue);
    }
  }

  for (const key of Object.keys(nodeIssues)) {
    if (!(key in grouped)) {
      delete nodeIssues[key];
    }
  }

  // Assign whole arrays: pushing onto a value returned by `??=` would bypass Svelte's proxy.
  for (const [key, list] of Object.entries(grouped)) {
    // Only when they differ, since every assignment redraws the node.
    if (!sameIssues(nodeIssues[key], list)) {
      nodeIssues[key] = list;
    }
  }
}
