import { ERROR_BRANCH } from "#lib/common/constants";
import {
  goesOnAfterFailure,
  hasErrorBranch,
  topologicalOrder,
} from "#lib/common/nodes";
import { previewOf } from "#lib/common/runs/run-records.ts";
import type {
  MessageSource,
  RunEvent,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from "#lib/common/types";
import { hasErrors, validateWorkflow } from "#lib/common/validation/validate-workflow.ts";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { executeForEach, runsPerItem } from "#lib/server/engine/for-each.ts";
import { executeWithRetries } from "#lib/server/engine/retries.ts";
import { stopReason } from "#lib/server/engine/run-time-limit.ts";
import type {
  RunSummary,
  Emit,
  NodeInput,
  NodeResult,
  RunContext,
  RunOptions,
} from "#lib/server/engine/types.ts";
import { hideSecretsIn, secretHider } from "#lib/server/security";

/** Shown for a failure without a message, such as `throw ""` in a Code node. */
const NO_REASON = "The step failed without saying why.";

/** One run in progress: which nodes are waiting, running and done, and what they passed on. */
class WorkflowRun {
  readonly workflow: Workflow;
  readonly emit: Emit;
  readonly signal: AbortSignal;

  readonly #order: WorkflowNode[];
  readonly #outputs = new Map<string, string>();
  readonly #branchTaken = new Map<string, string>();
  readonly #finished = new Set<string>();
  /** Finished or skipped: downstream nodes can decide whether to run. */
  readonly #settled = new Set<string>();
  readonly #pending: Set<string>;
  readonly #running = new Map<string, Promise<void>>();
  readonly #context: RunContext;

  // Cancels in-flight nodes when one fails, or when the caller cancels the run.
  readonly #stopRun = new AbortController();
  readonly #runSignal: AbortSignal;
  #failure: string | undefined;

  constructor({
    workflow,
    triggerInput,
    message,
    emit,
    signal,
    callStack,
  }: RunOptions) {
    this.workflow = workflow;
    this.emit = emit;
    this.signal = signal;

    this.#order = topologicalOrder(workflow);
    this.#pending = new Set(this.#order.map((node) => node.id));
    this.#runSignal = AbortSignal.any([signal, this.#stopRun.signal]);
    this.#context = {
      outputs: this.#outputs,
      triggerInput,
      message,
      emit,
      workflow: { id: workflow.id, name: workflow.name, defaultModel: workflow.defaultModel },
      callStack,
    };
  }

  async run(): Promise<void> {
    while (this.#failure === undefined && !this.signal.aborted) {
      this.#startReadyNodes();
      if (this.#running.size === 0) {
        break;
      }

      await Promise.race(this.#running.values());
    }

    // Let cancelled nodes finish reporting before the run ends.
    await Promise.all(this.#running.values());

    this.#reportEnd();
  }

  /** Starts or skips every node whose inputs have all settled. Skips can make more nodes ready. */
  #startReadyNodes() {
    let progressed = true;
    while (progressed) {
      progressed = false;
      for (const node of this.#order) {
        if (!this.#pending.has(node.id)) {
          continue;
        }

        const incoming = this.workflow.edges.filter((edge) => edge.target === node.id);
        if (!incoming.every((edge) => this.#settled.has(edge.source))) {
          continue;
        }

        this.#pending.delete(node.id);
        progressed = true;
        this.#startOrSkip(node, incoming);
      }
    }
  }

  #startOrSkip(
    node: WorkflowNode,
    incoming: WorkflowEdge[],
  ) {
    const active = incoming.filter((edge) => this.#carriesData(edge));
    if (incoming.length > 0 && active.length === 0) {
      this.#settled.add(node.id);
      this.emit({
        type: "node-skip",
        nodeId: node.id,
      });
      return;
    }

    const inputs = active.map((edge) => ({
      nodeId: edge.source,
      label: this.workflow.nodes.find((node) => node.id === edge.source)?.data.label ?? edge.source,
      output: this.#outputs.get(edge.source) ?? "",
    }));

    this.#start(node, inputs);
  }

  /** Whether a settled node passed data down this connection. */
  #carriesData(edge: WorkflowEdge): boolean {
    if (!this.#finished.has(edge.source)) {
      return false;
    }

    // A node that took no branch passes data down every output except its error branch.
    const branch = this.#branchTaken.get(edge.source);

    return branch === undefined ? edge.sourceHandle !== ERROR_BRANCH : edge.sourceHandle === branch;
  }

  #start(
    node: WorkflowNode,
    inputs: NodeInput[],
  ) {
    const input = inputs.map((item) => item.output).join("\n\n");

    this.emit({
      type: "node-start",
      nodeId: node.id,
      input: previewOf(input),
    });

    const execute = runsPerItem(node) ? executeForEach : executeWithRetries;
    const task = execute({
      node,
      input,
      inputs,
      context: this.#context,
      signal: this.#runSignal,
    }).then(
      (result) => this.#succeed(node, result),
      (error) => this.#fail(node, error),
    );

    this.#running.set(
      node.id,
      task.finally(() => this.#running.delete(node.id)),
    );
  }

  /** Records what a node passes on, and down which branch if it chose one. */
  #finish(
    node: WorkflowNode,
    output: string,
    branch?: string,
  ) {
    this.#outputs.set(node.id, output);
    if (branch) {
      this.#branchTaken.set(node.id, branch);
    }

    this.#finished.add(node.id);
    this.#settled.add(node.id);
  }

  #succeed(
    node: WorkflowNode,
    {
      output,
      meta,
      branch,
    }: NodeResult,
  ) {
    this.#finish(node, output, branch);
    this.emit({
      type: "node-end",
      nodeId: node.id,
      output,
      meta,
      ...(branch ? { branch } : {}),
    });
  }

  #fail(
    node: WorkflowNode,
    failure: unknown,
  ) {
    if (this.signal.aborted) {
      return this.#stop(node, stopReason(this.signal));
    }

    if (this.#failure !== undefined) {
      return this.#stop(node, "Stopped because another node failed.");
    }

    const error = describeClaudeError(failure).trim() || NO_REASON;
    if (hasErrorBranch(node.data)) {
      // The failure is handled: its message goes down the error branch and the run goes on.
      this.#finish(node, error, ERROR_BRANCH);
      this.emit({
        type: "node-error",
        nodeId: node.id,
        error,
        handled: true,
      });
      return;
    }

    if (goesOnAfterFailure(node.data)) {
      // The nodes after it run as usual, and read what went wrong in place of the result.
      this.#finish(node, `"${node.data.label}" failed: ${error}`);
      this.emit({
        type: "node-error",
        nodeId: node.id,
        error,
        handled: true,
        wentOn: true,
      });
      return;
    }

    this.#failure = error;
    this.#stop(node, error);
  }

  /** Reports a node that ended in an error, and cancels the nodes still running. */
  #stop(
    node: WorkflowNode,
    error: string,
  ) {
    this.emit({
      type: "node-error",
      nodeId: node.id,
      error,
    });
    this.#stopRun.abort();
  }

  #reportEnd() {
    if (this.#failure !== undefined || this.signal.aborted) {
      const error = this.#failure ?? stopReason(this.signal);

      this.emit({
        type: "run-end",
        ok: false,
        outputs: Object.fromEntries(this.#outputs),
        error,
      });
      return;
    }

    const results: Record<string, string> = {};
    for (const node of this.workflow.nodes) {
      const output = this.#outputs.get(node.id);
      if (node.data.kind === "output" && output !== undefined) {
        results[node.id] = output;
      }
    }

    this.emit({
      type: "run-end",
      ok: true,
      outputs: results,
    });
  }
}

/**
 * Runs a workflow and reports progress through `report`.
 * Each node starts as soon as everything feeding into it has finished, so independent branches run
 * at the same time. A node whose inputs were all skipped (for example the untaken side of an If) is
 * skipped too. If a node fails, the nodes still running are cancelled and the run stops, unless the node
 * has an error branch (the error message goes down that branch) or goes on after a failure (the message is
 * its output).
 */
export async function runWorkflow({
  workflow,
  triggerInput,
  message,
  report,
  signal,
  callStack = [],
}: {
  workflow: Workflow;
  triggerInput?: string;
  message?: MessageSource;
  report: Emit;
  signal: AbortSignal;
  callStack?: string[];
}): Promise<void> {
  // Everything a run reports (the live view, history, the run log, approvals, webhook and MCP replies)
  // goes through here, so a secret that comes back in a server's reply or error never leaves the run.
  // Nodes still hand each other the real text.
  const hide = secretHider();
  const emit: Emit = (event) => report(hideSecretsIn(event, hide));

  const issues = validateWorkflow(workflow);
  if (hasErrors(issues)) {
    const errors = issues.filter((issue) => issue.severity === "error");

    emit({
      type: "run-end",
      ok: false,
      outputs: {},
      error: `The workflow has ${errors.length} problem${errors.length === 1 ? "" : "s"} to fix first: ${errors[0].message}`,
      issues,
    });
    return;
  }

  await new WorkflowRun({
    workflow,
    triggerInput,
    message,
    emit,
    signal,
    callStack,
  }).run();
}

/** Runs a workflow without streaming and returns the final results, for webhooks, schedules, messages and Call workflow. */
export async function runToCompletion({
  workflow,
  input,
  message,
  signal,
  observe = () => {},
  callStack = [],
}: {
  workflow: Workflow;
  input: string;
  message?: MessageSource;
  signal: AbortSignal;
  observe?: Emit;
  callStack?: string[];
}): Promise<RunSummary> {
  let end: Extract<RunEvent, { type: "run-end" }> | undefined;

  await runWorkflow({
    workflow,
    triggerInput: input,
    message,
    report: (event) => {
      observe(event);
      if (event.type === "run-end") {
        end = event;
      }
    },
    signal,
    callStack,
  });

  const results: Record<string, string> = {};
  for (const [nodeId, output] of Object.entries(end?.outputs ?? {})) {
    const node = workflow.nodes.find((node) => node.id === nodeId);
    const label = node?.data.kind === "output" ? (node.data.config as { label: string }).label : "";

    results[label && !(label in results) ? label : nodeId] = output;
  }

  return { ok: end?.ok ?? false, results, ...(end?.error ? { error: end.error } : {}) };
}
