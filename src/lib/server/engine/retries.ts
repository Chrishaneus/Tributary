import { describeClaudeError, isModelUnavailable } from "#lib/server/claude/errors.ts";
import { nodeModel } from "#lib/server/claude/node-model.ts";
import { executeNode } from "#lib/server/engine/execute-node.ts";
import { sleep } from "#lib/server/engine/sleep.ts";
import type { ItemVariables } from "#lib/server/engine/template.ts";
import type { RunContext, NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import { canRetry, hasModel } from "#lib/common/nodes/specs/index.ts";
import type { WorkflowNode } from "#lib/common/types.ts";

/** Wait before retry n is 1 s, 2 s, 4 s, … */
const RETRY_BASE_DELAY_MS = 1000;

export class NodeTimeoutError extends Error {}

/**
 * Runs a node, applying its timeout and retry settings. Retries wait 1 s, 2 s, 4 s, … between attempts.
 * A cancelled run is never retried. When a Claude, Classify or Agent node's model is overloaded or no
 * longer offered, and the node has a fallback model, the node runs once more (with its retries) on that.
 */
export async function executeWithRetries({
  node,
  input,
  inputs,
  context,
  signal,
  variables,
}: {
  node: WorkflowNode;
  input: string;
  inputs: NodeInput[];
  context: RunContext;
  signal: AbortSignal;
  variables?: ItemVariables;
}): Promise<NodeResult> {
  try {
    return await withRetries({
      node,
      input,
      inputs,
      context,
      signal,
      variables,
    });
  } catch (error) {
    const { data } = node;
    if (!hasModel(data)) {
      throw error;
    }

    const fallback = data.config.fallbackModel.trim();
    if (
      !fallback ||
      signal.aborted ||
      !isModelUnavailable(error)
    ) {
      throw error;
    }

    const from = await nodeModel({
      model: data.config.model,
      context,
      input,
      variables,
      providerId: data.config.provider,
    });
    if (fallback === from) {
      throw error;
    }

    context.emit({
      type: "node-progress",
      nodeId: node.id,
      text: `${from} is unavailable (${describeClaudeError(error)}); trying the fallback model, ${fallback}.`,
    });

    const onFallback = {
      ...node,
      data: { ...data, config: { ...data.config, model: fallback, fallbackModel: "" } },
    } as WorkflowNode;
    const result = await withRetries({
      node: onFallback,
      input,
      inputs,
      context,
      signal,
      variables,
    });

    // Recorded with the run, so History says which model answered.
    return { ...result, meta: { ...result.meta, model: fallback, fallbackFrom: from } };
  }
}

async function withRetries({
  node,
  input,
  inputs,
  context,
  signal,
  variables,
}: {
  node: WorkflowNode;
  input: string;
  inputs: NodeInput[];
  context: RunContext;
  signal: AbortSignal;
  variables?: ItemVariables;
}): Promise<NodeResult> {
  const { data } = node;
  const settings = canRetry(data) ? data.config : undefined;
  const retries = settings?.retries ?? 0;
  const timeoutMs = (settings?.timeoutSeconds ?? 0) * 1000;

  for (let attempt = 0; ; attempt++) {
    const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const attemptSignal = timeout ? AbortSignal.any([signal, timeout]) : signal;
    try {
      return await executeNode({
        node,
        input,
        inputs,
        context,
        signal: attemptSignal,
        variables,
      });
    } catch (failure) {
      if (signal.aborted) {
        throw failure;
      }

      const error = timeout?.aborted ? new NodeTimeoutError(`Timed out after ${timeoutMs / 1000} seconds.`) : failure;
      if (attempt >= retries) {
        throw error;
      }

      context.emit({
        type: "node-retry",
        nodeId: node.id,
        attempt: attempt + 1,
        error: describeClaudeError(error),
      });
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
    }
  }
}
