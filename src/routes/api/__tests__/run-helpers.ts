// Helpers for tests that run whole workflows through /api/run, as the editor does. The test file
// itself must mock "$app/env/private".
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { NodeKind, RunEvent, Workflow, WorkflowNode } from "#lib/common/types.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import * as decide from "../approvals/[id]/+server";
import * as run from "../run/+server";

/** A node of `kind` with its default settings and these changes. */
export function node<K extends NodeKind>(
  id: string,
  kind: K,
  config: Record<string, unknown> = {},
  x = 0,
): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x, y: 0 },
    data: { kind, label: id, config: { ...NODE_DEFAULTS[kind].config, ...config } },
  } as WorkflowNode;
}

/** Connects the nodes in a chain; "a>b:approved" connects a's approved branch to b. */
export const chain = (...links: string[]) =>
  links.map((link) => {
    const [from, rest] = link.split(">");
    const [to, branch] = rest.split(":");

    return { id: `${from}-${to}`, source: from, target: to, ...(branch ? { sourceHandle: branch } : {}) };
  });

/**
 * Saves the workflow (so its run is kept in history) and runs it through /api/run, answering each
 * Ask a person step with `approve`. Returns every event the run streamed.
 */
export async function runWorkflow(
  workflow: Workflow,
  input: string,
  approve?: boolean,
): Promise<RunEvent[]> {
  await saveWorkflow(workflow);
  const request = new Request("http://localhost:3000/api/run", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      workflow,
      input,
    }),
  });
  const response = await (run.POST as unknown as (event: unknown) => Promise<Response>)({ request });
  const events: RunEvent[] = [];
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }

    pending += value;
    const lines = pending.split("\n");

    pending = lines.pop()!;

    for (const line of lines.filter(Boolean)) {
      const event = JSON.parse(line) as RunEvent;

      events.push(event);

      if (event.type === "node-waiting") {
        if (approve === undefined) {
          throw new Error(`The run asked "${event.message}" unexpectedly.`);
        }

        const answer = new Request(`http://localhost:3000/api/approvals/${event.approvalId}`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            approved: approve,
            note: approve ? "Ship it" : "Not yet",
          }),
        });

        await (decide.POST as unknown as (event: unknown) => Promise<Response>)({
          params: { id: event.approvalId },
          request: answer,
        });
      }
    }
  }

  return events;
}

export const ended = (events: RunEvent[]) =>
  events.find((event) => event.type === "run-end") as Extract<RunEvent, { type: "run-end" }>;
export const ranNodes = (events: RunEvent[]) =>
  events.filter((event) => event.type === "node-end").map((event) => (event as { nodeId: string }).nodeId);
export const outputOf = (
  events: RunEvent[],
  id: string,
) =>
  (events.find((event) => event.type === "node-end" && event.nodeId === id) as { output: string } | undefined)?.output;
