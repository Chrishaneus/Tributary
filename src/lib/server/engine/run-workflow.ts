import { ERROR_BRANCH, hasErrorBranch } from "#lib/common/branches.ts";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { executeForEach, runsPerItem } from "#lib/server/engine/for-each.ts";
import { executeWithRetries } from "#lib/server/engine/retries.ts";
import type { Emit, NodeInput, RunContext } from "#lib/server/engine/types.ts";
import { topologicalOrder } from "#lib/common/graph.ts";
import { previewOf, type RunEvent, type Workflow, type WorkflowNode } from "#lib/common/types.ts";
import { hasErrors, validateWorkflow } from "#lib/common/validation.ts";
import { hideSecretsIn, secretHider } from "#lib/server/security/hide-secrets.ts";

/**
 * Runs a workflow and reports progress through `emit`.
 * Each node starts as soon as everything feeding into it has finished, so independent branches run
 * at the same time. A node whose inputs were all skipped (for example the untaken side of an If) is
 * skipped too. If a node fails, the nodes still running are cancelled and the run stops, unless the node
 * has an error branch: then the error message goes down that branch and the run goes on.
 */
export async function runWorkflow(
  workflow: Workflow,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
  callStack: string[] = [],
): Promise<void> {
  // Everything a run reports (the live view, history, the run log, approvals, webhook and MCP replies)
  // goes through here, so a secret that comes back in a server's reply or error never leaves the run.
  // Nodes still hand each other the real text.
  const report = emit;
  const hide = secretHider();
  emit = (event) => report(hideSecretsIn(event, hide));

  const issues = validateWorkflow(workflow);
  if (hasErrors(issues)) {
    const errors = issues.filter((i) => i.severity === "error");
    emit({
      type: "run-end",
      ok: false,
      outputs: {},
      error: `The workflow has ${errors.length} problem${errors.length === 1 ? "" : "s"} to fix first: ${errors[0].message}`,
      issues,
    });
    return;
  }

  const order = topologicalOrder(workflow);
  const outputs = new Map<string, string>();
  const branchTaken = new Map<string, string>();
  const finished = new Set<string>();
  /** Finished or skipped: downstream nodes can decide whether to run. */
  const settled = new Set<string>();
  const pending = new Set(order.map((n) => n.id));
  const running = new Map<string, Promise<void>>();

  // Cancels in-flight nodes when one fails, or when the caller cancels the run.
  const stopRun = new AbortController();
  const runSignal = AbortSignal.any([signal, stopRun.signal]);
  let failure: string | undefined;

  const context: RunContext = {
    outputs,
    triggerInput,
    emit,
    workflow: { id: workflow.id, name: workflow.name, defaultModel: workflow.defaultModel },
    callStack,
  };
  const incomingOf = (id: string) => workflow.edges.filter((e) => e.target === id);

  function start(node: WorkflowNode, inputs: NodeInput[]) {
    const input = inputs.map((i) => i.output).join("\n\n");
    emit({ type: "node-start", nodeId: node.id, input: previewOf(input) });
    const execute = runsPerItem(node) ? executeForEach : executeWithRetries;
    const task = execute(node, input, inputs, context, runSignal).then(
      (result) => {
        outputs.set(node.id, result.output);
        if (result.branch) branchTaken.set(node.id, result.branch);
        finished.add(node.id);
        settled.add(node.id);
        emit({
          type: "node-end",
          nodeId: node.id,
          output: result.output,
          meta: result.meta,
          ...(result.branch ? { branch: result.branch } : {}),
        });
      },
      (err) => {
        let message: string;
        if (signal.aborted) {
          message = "Run cancelled.";
        } else if (failure) {
          message = "Stopped because another node failed.";
        } else if (hasErrorBranch(node.data)) {
          // The failure is handled: its message goes down the error branch and the run goes on.
          message = describeClaudeError(err);
          outputs.set(node.id, message);
          branchTaken.set(node.id, ERROR_BRANCH);
          finished.add(node.id);
          settled.add(node.id);
          emit({ type: "node-error", nodeId: node.id, error: message, handled: true });
          return;
        } else {
          message = failure = describeClaudeError(err);
        }
        emit({ type: "node-error", nodeId: node.id, error: message });
        stopRun.abort();
      },
    );
    running.set(
      node.id,
      task.finally(() => running.delete(node.id)),
    );
  }

  while (!failure && !signal.aborted) {
    // Start or skip every node whose inputs have all settled. Skips can make more nodes ready.
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const node of order) {
        if (!pending.has(node.id)) continue;
        const incoming = incomingOf(node.id);
        if (!incoming.every((e) => settled.has(e.source))) continue;
        pending.delete(node.id);
        progressed = true;
        const active = incoming.filter((e) => {
          if (!finished.has(e.source)) return false;
          // A node that took no branch passes data down every output except its error branch.
          const branch = branchTaken.get(e.source);
          return branch === undefined ? e.sourceHandle !== ERROR_BRANCH : e.sourceHandle === branch;
        });
        if (incoming.length > 0 && active.length === 0) {
          settled.add(node.id);
          emit({ type: "node-skip", nodeId: node.id });
          continue;
        }
        start(
          node,
          active.map((e) => ({
            nodeId: e.source,
            label: workflow.nodes.find((n) => n.id === e.source)?.data.label ?? e.source,
            output: outputs.get(e.source) ?? "",
          })),
        );
      }
    }
    if (running.size === 0) break;
    await Promise.race(running.values());
  }
  // Let cancelled nodes finish reporting before the run ends.
  await Promise.all(running.values());

  if (failure || signal.aborted) {
    emit({ type: "run-end", ok: false, outputs: Object.fromEntries(outputs), error: failure ?? "Run cancelled." });
    return;
  }

  const finalOutputs: Record<string, string> = {};
  for (const node of workflow.nodes) {
    if (node.data.kind === "output" && outputs.has(node.id)) finalOutputs[node.id] = outputs.get(node.id)!;
  }
  emit({ type: "run-end", ok: true, outputs: finalOutputs });
}

export interface RunSummary {
  ok: boolean;
  /** Output results keyed by the output node's result label (or its id when labels repeat). */
  results: Record<string, string>;
  error?: string;
}

/** Runs a workflow without streaming and returns the final results, for webhooks, schedules and Call workflow. */
export async function runToCompletion(
  workflow: Workflow,
  input: string,
  signal: AbortSignal,
  observe: Emit = () => {},
  callStack: string[] = [],
): Promise<RunSummary> {
  let end: Extract<RunEvent, { type: "run-end" }> | undefined;
  await runWorkflow(
    workflow,
    input,
    (event) => {
      observe(event);
      if (event.type === "run-end") end = event;
    },
    signal,
    callStack,
  );
  const results: Record<string, string> = {};
  for (const [nodeId, output] of Object.entries(end?.outputs ?? {})) {
    const node = workflow.nodes.find((n) => n.id === nodeId);
    const label = node?.data.kind === "output" ? (node.data.config as { label: string }).label : "";
    results[label && !(label in results) ? label : nodeId] = output;
  }
  return { ok: end?.ok ?? false, results, ...(end?.error ? { error: end.error } : {}) };
}
