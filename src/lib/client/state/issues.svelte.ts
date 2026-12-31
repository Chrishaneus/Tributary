import type { Issue } from "#lib/common/validation.ts";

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
    nodeIssues[key] = list;
  }
}
