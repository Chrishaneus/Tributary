import { executeWithRetries } from "#lib/server/engine/retries.ts";
import type {
  RunContext,
  NodeInput,
  NodeResult,
} from "#lib/server/engine/types.ts";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { goesOnAfterFailure } from "#lib/common/nodes";
import { totalEstimate } from "#lib/common/models/pricing.ts";
import { canRunPerItem } from "#lib/common/nodes/specs";
import type { NodeKind, WorkflowNode } from "#lib/common/types";

/** How many list items a "once per item" node processes at the same time. */
export const ITEM_CONCURRENCY = 3;

/**
 * Kinds that take the items one at a time, in order: a change can build on the one before it. They add what they
 * found to the item.
 */
const IN_ORDER = new Set<NodeKind>(["agent", "git", "repository"]);

/** Whether a node is set to run once per item of a JSON list input. */
export const runsPerItem = ({ data }: WorkflowNode): boolean => canRunPerItem(data) && Boolean(data.config.forEach);

/** The list in a node's input. */
function listIn(input: string): unknown[] {
  let items: unknown;
  try {
    items = JSON.parse(input);
  } catch {
    throw new Error('"Run once per item" needs a JSON list as input. Put a Split node before this one.');
  }

  if (!Array.isArray(items)) {
    throw new Error('"Run once per item" needs a JSON list as input, not a single value.');
  }

  return items;
}

/**
 * Runs a node once per item of its JSON list input and outputs a JSON list of the results, in order.
 * With a node that goes on after a failure, an item that fails has its error in place of a result.
 * Token counts and costs of model calls are added up across items.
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
  const items = listIn(input);
  const results: unknown[] = new Array(items.length);
  const metas: (Record<string, unknown> | undefined)[] = [];
  let next = 0;
  let done = 0;
  let failures = 0;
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

        results[index] = result.itemFields ? withFields(item, result.itemFields) : parseIfJson(node, result.output);
        metas.push(result.meta);
      } catch (error) {
        if (itemSignal.aborted || !goesOnAfterFailure(node.data)) {
          failed.abort();
          throw error;
        }

        const message = describeClaudeError(error);

        failures++;
        results[index] = IN_ORDER.has(node.data.kind) ? withFields(item, { error: message }) : `Failed: ${message}`;
        context.emit({
          type: "node-progress",
          nodeId: node.id,
          text: `item ${index + 1} failed, going on without it: ${message}`,
        });
      }

      done++;
      context.emit({
        type: "node-delta",
        nodeId: node.id,
        text: `Item ${done} of ${items.length} done\n`,
      });
    }
  };

  const workers = IN_ORDER.has(node.data.kind) ? 1 : ITEM_CONCURRENCY;

  await Promise.all(Array.from({ length: Math.min(workers, items.length) }, worker));

  return {
    output: JSON.stringify(results, null, 2),
    meta: { items: items.length, ...(failures ? { failedItems: failures } : {}), ...usageOf(metas) },
  };
}

/** The model calls' tokens and costs, added up; nothing when no model was called. */
function usageOf(metas: (Record<string, unknown> | undefined)[]): Record<string, unknown> {
  const called = metas.find((meta) => typeof meta?.model === "string");
  if (!called) {
    return {};
  }

  const sum = (key: string) =>
    metas.reduce((total, meta) => total + (typeof meta?.[key] === "number" ? (meta[key] as number) : 0), 0);

  return {
    model: called.model,
    ...(called.providerKind ? { provider: called.provider, providerKind: called.providerKind } : {}),
    inputTokens: sum("inputTokens"),
    outputTokens: sum("outputTokens"),
    cacheReadTokens: sum("cacheReadTokens"),
    cacheWriteTokens: sum("cacheWriteTokens"),
    ...totalEstimate(metas),
    ...(metas.some((meta) => meta?.mock) ? { mock: true } : {}),
  };
}

/** An item with what a node found out about it. One that isn't an object is kept as "item". */
function withFields(
  item: unknown,
  fields: Record<string, unknown>,
): Record<string, unknown> {
  const isObject = typeof item === "object" && item !== null && !Array.isArray(item);
  return { ...(isObject ? item : { item }), ...fields };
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
