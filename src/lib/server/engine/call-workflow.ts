import { MAX_CALL_DEPTH } from "#lib/common/validation/limits.ts";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import type { NodeResult, RunContext } from "#lib/server/engine/types.ts";
import { getWorkflow, InvalidIdError } from "#lib/server/storage/workflows.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import type { RunEvent, Workflow } from "#lib/common/types.ts";

async function load(id: string): Promise<Workflow> {
  let raw: Workflow | null;
  try {
    raw = await getWorkflow(id);
  } catch (err) {
    if (err instanceof InvalidIdError) {
      raw = null;
    } else {
      throw err;
    }
  }

  if (!raw) throw new Error(`There is no saved workflow with the id "${id}".`);

  try {
    return parseWorkflow(raw);
  } catch (err) {
    if (err instanceof SchemaError) {
      throw new Error(`The workflow "${raw.name}" can't be loaded: ${err.message}`, { cause: err });
    }
    throw err;
  }
}

/** A run's results as one text: the result itself when there is one, otherwise JSON keyed by label. */
function resultsAsText(results: Record<string, string>): string {
  const values = Object.values(results);
  if (values.length === 0) return "";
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

  if (stack.length > MAX_CALL_DEPTH) throw new Error(`Calls can nest at most ${MAX_CALL_DEPTH} deep.`);

  const workflow = await load(id);
  const labelOf = (nodeId: string) => workflow.nodes.find((n) => n.id === nodeId)?.data.label ?? nodeId;

  const report = (event: RunEvent) => {
    if (event.type === "node-end") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: done`);
    } else if (event.type === "node-error") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: ${event.error}`);
    } else if (event.type === "node-waiting") {
      onProgress(`${workflow.name} › ${labelOf(event.nodeId)}: waiting for approval`);
    }
  };

  const summary = await runToCompletion({ workflow, input, signal, observe: report, callStack: stack });
  if (!summary.ok) throw new Error(`"${workflow.name}" failed: ${summary.error ?? "unknown error"}`);

  return {
    output: resultsAsText(summary.results),
    meta: { workflow: workflow.name, results: Object.keys(summary.results) },
  };
}
