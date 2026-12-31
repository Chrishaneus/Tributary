import type { NodeRunState } from "#lib/client/state/types.ts";

/** Live run state per node id. Kept out of node data so it never gets saved with the workflow. */
export const runState: Record<string, NodeRunState> = $state({});

export function resetRunState(nodeIds: string[] = []): void {
  for (const key of Object.keys(runState)) {
    delete runState[key];
  }

  for (const id of nodeIds) {
    runState[id] = { status: "pending", output: "" };
  }
}
