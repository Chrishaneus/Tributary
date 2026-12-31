import { runWorkflow } from "#lib/client/api.ts";
import type { RunLogEntry } from "#lib/client/flow.ts";
import { resetRunState, runState } from "#lib/client/state/run-state.svelte.ts";
import { ERROR_BRANCH } from "#lib/common/branches.ts";
import { dateTimeOf, timeOf } from "#lib/common/format.ts";
import { truncationNote } from "#lib/common/truncation.ts";
import type { RunEvent, RunRecord, ToolCallRecord, Workflow } from "#lib/common/types.ts";

const now = () => new Date().toLocaleTimeString();

/** A tool call's log entry, which opens to its arguments and result. */
export function toolCallEntry(label: string, call: ToolCallRecord, time: string): RunLogEntry {
  const firstLine = call.ok ? "" : `: ${(call.result ?? "").split("\n")[0].slice(0, 120)}`;
  return {
    time,
    text: `${label}: ${call.name} ${call.ok ? "returned" : "failed"}${firstLine}`,
    kind: call.ok ? "info" : "error",
    ...(call.input !== undefined
      ? { details: `Arguments:\n${call.input}\n\n${call.ok ? "Result" : "Error"}:\n${call.result ?? ""}` }
      : {}),
  };
}

/**
 * Runs workflows from the editor and keeps what the run panel shows: the log, the final outputs, and
 * (through the shared runState store) each node's status and output.
 */
export class RunSession {
  running = $state(false);
  log = $state<RunLogEntry[]>([]);
  outputs = $state<Record<string, string>>({});
  /** Bumped after each run so the history list reloads. */
  version = $state(0);
  /** Bumped when a node starts waiting for approval, so the approvals list reloads at once. */
  waitingVersion = $state(0);

  #abort: AbortController | null = null;

  /** @param labelOf Turns a node id into the label shown in the log. */
  constructor(private labelOf: (nodeId: string) => string) {}

  reset() {
    resetRunState();
    this.log = [];
    this.outputs = {};
  }

  async start(workflow: Workflow, input: string) {
    const controller = new AbortController();
    this.#abort = controller;
    this.running = true;
    resetRunState(workflow.nodes.map((n) => n.id));
    this.outputs = {};
    this.log = [{ time: now(), text: "Run started", kind: "info" }];
    try {
      await runWorkflow(workflow, input, (event) => this.#handle(event), controller.signal);
    } catch (err) {
      this.#write(controller.signal.aborted ? "Run cancelled" : (err as Error).message, "error");
    } finally {
      this.running = false;
      this.#abort = null;
      this.version++;
    }
  }

  stop() {
    this.#abort?.abort();
  }

  /** Shows a past run's node statuses and outputs. `currentNodeIds` are the nodes now on the canvas. */
  show(record: RunRecord, currentNodeIds: string[]) {
    resetRunState();
    for (const [id, n] of Object.entries(record.nodes)) {
      runState[id] = {
        status: n.status,
        input: n.input,
        output: n.output ?? "",
        error: n.error,
        meta: n.meta,
        branch: n.branch,
        toolCalls: n.toolCalls,
      };
    }
    this.outputs = record.outputs;
    const missing = Object.keys(record.nodes).filter((id) => !currentNodeIds.includes(id)).length;
    this.log = [
      {
        time: timeOf(record.startedAt),
        text: `Showing a past run (${record.trigger}) from ${dateTimeOf(record.startedAt)}${
          record.input ? `, input: ${record.input.slice(0, 80)}` : ""
        }`,
        kind: "info",
      },
      ...(record.error ? [{ time: "", text: `It stopped: ${record.error}`, kind: "error" as const }] : []),
      ...(missing
        ? [{ time: "", text: `${missing} node(s) from that run no longer exist.`, kind: "info" as const }]
        : []),
      ...Object.entries(record.nodes).flatMap(([id, n]) =>
        (n.toolCalls ?? []).map((call) => toolCallEntry(this.labelOf(id), call, "")),
      ),
    ];
  }

  #write(text: string, kind: RunLogEntry["kind"] = "info") {
    this.log = [...this.log, { time: now(), text, kind }];
  }

  #handle(event: RunEvent) {
    const label = "nodeId" in event ? this.labelOf(event.nodeId) : "";
    switch (event.type) {
      case "node-start":
        runState[event.nodeId] = { status: "running", input: event.input, output: "" };
        this.#write(`${label} started`);
        break;
      case "node-delta": {
        const previous = runState[event.nodeId] ?? { status: "running", output: "" };
        runState[event.nodeId] = { ...previous, output: previous.output + event.text };
        break;
      }
      case "node-thinking": {
        const previous = runState[event.nodeId] ?? { status: "running", output: "" };
        runState[event.nodeId] = { ...previous, thinking: (previous.thinking ?? "") + event.text };
        break;
      }
      case "node-end":
        runState[event.nodeId] = {
          status: "success",
          input: runState[event.nodeId]?.input,
          output: event.output,
          thinking: runState[event.nodeId]?.thinking,
          toolCalls: runState[event.nodeId]?.toolCalls,
          meta: event.meta,
          branch: event.branch,
        };
        {
          const note = truncationNote(event.meta);
          this.#write(`${label} finished${note ? `. ${note}` : ""}`, note ? "error" : "success");
        }
        for (const hop of (event.meta?.fallbacks ?? []) as {
          from: string;
          to: string;
        }[]) {
          this.#write(`${label}: ${hop.from} declined, so ${hop.to} answered instead`);
        }
        break;
      case "node-retry":
        runState[event.nodeId] = { status: "running", input: runState[event.nodeId]?.input, output: "" };
        this.#write(`${label} failed (${event.error}). Retry ${event.attempt}…`, "error");
        break;
      case "node-waiting":
        runState[event.nodeId] = { ...(runState[event.nodeId] ?? { output: "" }), status: "waiting" };
        this.#write(`${label} is waiting for approval: ${event.message.split("\n")[0].slice(0, 80)}`);
        this.waitingVersion++;
        break;
      case "node-progress":
        // A node that waited for approval (an Agent's tool call) goes on working.
        if (runState[event.nodeId]?.status === "waiting") {
          runState[event.nodeId] = { ...runState[event.nodeId], status: "running" };
        }
        this.#write(`${label}: ${event.text}`);
        break;
      case "node-tool-call": {
        const previous = runState[event.nodeId] ?? { status: "running", output: "" };
        runState[event.nodeId] = { ...previous, toolCalls: [...(previous.toolCalls ?? []), event.call] };
        this.log = [...this.log, toolCallEntry(label, event.call, now())];
        break;
      }
      case "node-skip":
        runState[event.nodeId] = { status: "skipped", output: "" };
        this.#write(`${label} skipped`);
        break;
      case "node-error":
        runState[event.nodeId] = {
          status: "error",
          input: runState[event.nodeId]?.input,
          toolCalls: runState[event.nodeId]?.toolCalls,
          output: "",
          error: event.error,
          ...(event.handled ? { branch: ERROR_BRANCH } : {}),
        };
        this.#write(
          event.handled
            ? `${label} failed, continuing down its error branch: ${event.error}`
            : `${label}: ${event.error}`,
          "error",
        );
        break;
      case "run-end":
        this.outputs = event.outputs;
        if (event.ok) {
          this.#write("Run complete", "success");
        } else if (event.error) {
          this.#write(`Run stopped: ${event.error}`, "error");
        }
        break;
    }
  }
}
