import { executeWithRetries } from "#lib/server/engine/retries.ts";
import type { RunContext, NodeInput, NodeResult } from "#lib/server/engine/types.ts";
import { canRunPerItem } from "#lib/common/nodes/specs/index.ts";
import type { WorkflowNode } from "#lib/common/types.ts";

/** How many list items a "once per item" node processes at the same time. */
export const ITEM_CONCURRENCY = 3;

/** Whether a node is set to run once per item of a JSON list input. */
export const runsPerItem = ({ data }: WorkflowNode): boolean => canRunPerItem(data) && Boolean(data.config.forEach);

/**
 * Runs a node once per item of its JSON list input and outputs a JSON list of the results, in order.
 * Token counts from Claude calls are added up across items.
 */
export async function executeForEach({
  node,
  input,
  inputs,
  context,
  signal,
}: {
  node: WorkflowNode;
  input: string;
  inputs: NodeInput[];
  context: RunContext;
  signal: AbortSignal;
}): Promise<NodeResult> {
  let items: unknown;
  try {
    items = JSON.parse(input);
  } catch {
    throw new Error('"Run once per item" needs a JSON list as input. Put a Split node before this one.');
  }

  if (!Array.isArray(items)) {
    throw new Error('"Run once per item" needs a JSON list as input, not a single value.');
  }

  const results: unknown[] = new Array(items.length);
  const metas: (Record<string, unknown> | undefined)[] = [];
  let next = 0;
  let done = 0;
  // The first failure stops the other items: their results would be thrown away, and the run may go on
  // (down the node's error branch) without anything else stopping them.
  const failed = new AbortController();
  const itemSignal = AbortSignal.any([signal, failed.signal]);

  const worker = async () => {
    while (next < items.length && !itemSignal.aborted) {
      const index = next++;
      const item = items[index];
      const variables = { item: typeof item === "string" ? item : JSON.stringify(item), index: String(index) };
      try {
        const result = await executeWithRetries({
          node,
          input,
          inputs,
          context,
          signal: itemSignal,
          variables,
        });

        results[index] = parseIfJson(node, result.output);
        metas.push(result.meta);
      } catch (error) {
        failed.abort();
        throw error;
      }

      done++;
      context.emit({
        type: "node-delta",
        nodeId: node.id,
        text: `Item ${done} of ${items.length} done\n`,
      });
    }
  };

  await Promise.all(Array.from({ length: Math.min(ITEM_CONCURRENCY, items.length) }, worker));

  const sum = (key: string) =>
    metas.reduce((total, meta) => total + (typeof meta?.[key] === "number" ? (meta[key] as number) : 0), 0);
  const model = metas.find((meta) => typeof meta?.model === "string")?.model;

  return {
    output: JSON.stringify(results, null, 2),
    meta: {
      items: items.length,
      ...(model
        ? {
            model,
            inputTokens: sum("inputTokens"),
            outputTokens: sum("outputTokens"),
            cacheReadTokens: sum("cacheReadTokens"),
            cacheWriteTokens: sum("cacheWriteTokens"),
            ...(metas.some((meta) => meta?.mock) ? { mock: true } : {}),
          }
        : {}),
    },
  };
}

/** Claude JSON replies go into the result list as objects, not as quoted strings. */
export function parseIfJson(
  node: WorkflowNode,
  output: string,
): unknown {
  if (node.data.kind !== "claude" || node.data.config.outputFormat !== "json") {
    return output;
  }

  try {
    return JSON.parse(output);
  } catch {
    return output;
  }
}
