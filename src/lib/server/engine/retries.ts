import { describeClaudeError } from "#lib/server/claude/client.ts";
import { executeNode } from "#lib/server/engine/execute-node.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { ItemVars } from "#lib/server/engine/template.ts";
import type { Emit, NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import type { WorkflowNode } from "#lib/shared/types.ts";

/** Wait before retry n is 1 s, 2 s, 4 s, … */
const RETRY_BASE_DELAY_MS = 1000;

export class NodeTimeoutError extends Error {}

/**
 * Runs a node, applying its timeout and retry settings. Retries wait 1 s, 2 s, 4 s, … between attempts.
 * A cancelled run is never retried.
 */
export async function executeWithRetries(
  node: WorkflowNode,
  input: string,
  inputs: NodeInput[],
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
  vars?: ItemVars,
): Promise<NodeResult> {
  const { data } = node;
  const settings = data.kind === "claude" || data.kind === "http" || data.kind === "browser" ? data.config : undefined;
  const retries = settings?.retries ?? 0;
  const timeoutMs = (settings?.timeoutSeconds ?? 0) * 1000;

  for (let attempt = 0; ; attempt++) {
    const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const attemptSignal = timeout ? AbortSignal.any([signal, timeout]) : signal;
    try {
      return await executeNode(node, input, inputs, outputs, triggerInput, emit, attemptSignal, vars);
    } catch (err) {
      if (signal.aborted) throw err;
      const error = timeout?.aborted ? new NodeTimeoutError(`Timed out after ${timeoutMs / 1000} seconds.`) : err;
      if (attempt >= retries) throw error;
      emit({ type: "node-retry", nodeId: node.id, attempt: attempt + 1, error: describeClaudeError(error) });
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
    }
  }
}
