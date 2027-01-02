import { MAX_CALL_DEPTH } from "#lib/common/constants";
import type { RunEvent } from "#lib/common/types";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import type { NodeResult, RunContext } from "#lib/server/engine/types.ts";
import { loadSavedWorkflow } from "#lib/server/storage/load-workflow.ts";

/** A run's results as one text: the result itself when there is one, otherwise JSON keyed by label. */
function resultsAsText(results: Record<string, string>): string {
  const values = Object.values(results);
  if (values.length === 0) {
    return "";
  }

  return values.length === 1 ? values[0] : JSON.stringify(results, null, 2);
}

/**
 * Runs the saved workflow `id` with `input`, as one step of the current run. Its Output results become
 * this step's output: the text itself when there is one, otherwise a JSON object keyed by result label.
 */
export async function callWorkflow({
  id,
  input,
  context,
  signal,
  onProgress,
}: {
  id: string;
  input: string;
  context: RunContext;
  signal: AbortSignal;
  onProgress: (line: string) => void;
}): Promise<NodeResult> {
  const stack = [...context.callStack, context.workflow.id];
  if (stack.includes(id)) {
    throw new Error("This call would start a loop: a workflow can't call itself, even through others.");
  }

  if (stack.length > MAX_CALL_DEPTH) {
    throw new Error(`Calls can nest at most ${MAX_CALL_DEPTH} deep.`);
  }

  const workflow = await loadSavedWorkflow(id);
  const labelOf = (nodeId: string) => workflow.nodes.find((node) => node.id === nodeId)?.data.label ?? nodeId;

  const report = (event: RunEvent) => {
    if (event.type === "node-end") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: done`);
    } else if (event.type === "node-error") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: ${event.error}`);
    } else if (event.type === "node-waiting") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: waiting for approval`);
    }
  };

  const summary = await runToCompletion({
    workflow,
    input,
    message: context.message,
    signal,
    observe: report,
    callStack: stack,
  });
  if (!summary.ok) {
    throw new Error(`"${workflow.name}" failed: ${summary.error ?? "unknown error"}`);
  }

  return {
    output: resultsAsText(summary.results),
    meta: { workflow: workflow.name, results: Object.keys(summary.results) },
  };
}
