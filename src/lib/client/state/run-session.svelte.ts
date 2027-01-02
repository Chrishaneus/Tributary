import { runWorkflow } from "#lib/client/api/endpoints.ts";
import { dateTimeOf, timeOf } from "#lib/client/format.ts";
import { resetRunState, runState } from "#lib/client/state/run-state.svelte.ts";
import type {
  LiveRun,
  NodeRunState,
  RunEventOf,
  RunLogEntry,
} from "#lib/client/state/types.ts";
import { ERROR_BRANCH } from "#lib/common/constants";
import { truncationNote } from "#lib/common/runs/truncation.ts";
import type {
  RunEvent,
  RunRecord,
  ToolCallRecord,
  Workflow,
} from "#lib/common/types";

const now = () => new Date().toLocaleTimeString();

/** A tool call's log entry, which opens to its arguments and result. */
export function toolCallEntry(
  label: string,
  call: ToolCallRecord,
  time: string,
): RunLogEntry {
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
 * Runs workflows from the editor, one at a time for each workflow. A run goes on when another workflow opens, and is
 * back on the canvas when its own workflow opens again. Keeps what the run panel shows: the log, the final outputs, and
 * (through the shared runState store) each node's status and output.
 */
export class RunSession {
  /** Whether a run of the open workflow is going. */
  running = $state(false);
  log = $state<RunLogEntry[]>([]);
  outputs = $state<Record<string, string>>({});
  /** Bumped after each run so the history list reloads. */
  version = $state(0);
  /** Bumped when a node starts waiting for approval, so the approvals list reloads at once. */
  waitingVersion = $state(0);

  /** The runs that are going, by workflow. */
  #live: Record<string, LiveRun> = {};
  /** The one on the canvas. Events of the others are only kept. */
  #shown: LiveRun | null = null;
  /** When the event being handled arrived, which is earlier than now for a run that's shown again. */
  #eventTime: string | null = null;

  /** @param labelOf Turns a node id into the label shown in the log. */
  constructor(private labelOf: (nodeId: string) => string) {}

  /** Clears the canvas for a workflow that opens, and shows its run if one is going. */
  open(workflowId: string) {
    this.#shown = null;
    this.running = false;
    resetRunState();
    this.log = [];
    this.outputs = {};

    const run = this.#live[workflowId];
    if (run) {
      this.#follow(run);
    }
  }

  async start(
    workflow: Workflow,
    input: string,
  ) {
    const controller = new AbortController();
    const run: LiveRun = {
      startedAt: now(),
      nodeIds: workflow.nodes.map((node) => node.id),
      events: [],
      controller,
    };

    this.#live[workflow.id] = run;
    this.#follow(run);

    try {
      await runWorkflow({
        workflow,
        input,
        onEvent: (event) => this.#receive(run, event),
        signal: controller.signal,
      });
    } catch (error) {
      if (this.#shown === run) {
        this.#write(controller.signal.aborted ? "Run cancelled" : (error as Error).message, "error");
      }
    } finally {
      delete this.#live[workflow.id];
      if (this.#shown === run) {
        this.#shown = null;
        this.running = false;
      }

      this.version++;
    }
  }

  /** Stops the run on the canvas. */
  stop() {
    this.#shown?.controller.abort();
  }

  /** Puts a run that's going on the canvas, with what happened in it so far. */
  #follow(run: LiveRun) {
    this.#shown = run;
    this.running = true;
    resetRunState(run.nodeIds);
    this.outputs = {};
    this.log = [{ time: run.startedAt, text: "Run started", kind: "info" }];

    for (const { time, event } of run.events) {
      this.#eventTime = time;
      this.#handle(event);
    }

    this.#eventTime = null;
  }

  #receive(
    run: LiveRun,
    event: RunEvent,
  ) {
    run.events.push({
      time: now(),
      event,
    });
    if (this.#shown === run) {
      this.#handle(event);
    }
  }

  /** Shows a past run's node statuses and outputs. `currentNodeIds` are the nodes now on the canvas. */
  show(
    record: RunRecord,
    currentNodeIds: string[],
  ) {
    resetRunState();

    for (const [id, node] of Object.entries(record.nodes)) {
      runState[id] = {
        status: node.status,
        input: node.input,
        output: node.output ?? "",
        error: node.error,
        meta: node.meta,
        branch: node.branch,
        wentOn: node.wentOn,
        toolCalls: node.toolCalls,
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
      ...(record.failedSteps
        ? [{ time: "", text: `It went on without: ${record.failedSteps.join(", ")}`, kind: "error" as const }]
        : []),
      ...(missing
        ? [{ time: "", text: `${missing} node(s) from that run no longer exist.`, kind: "info" as const }]
        : []),
      ...Object.entries(record.nodes).flatMap(([id, node]) =>
        (node.toolCalls ?? []).map((call) => toolCallEntry(this.labelOf(id), call, "")),
      ),
    ];
  }

  #write(
    text: string,
    kind: RunLogEntry["kind"] = "info",
  ) {
    this.log = [...this.log, { time: this.#eventTime ?? now(), text, kind }];
  }

  /** Changes a node's state, keeping what it isn't told to change. */
  #update(
    nodeId: string,
    change: Partial<NodeRunState> | ((state: NodeRunState) => Partial<NodeRunState>),
  ) {
    const state = runState[nodeId] ?? { status: "running", output: "" };
    runState[nodeId] = { ...state, ...(typeof change === "function" ? change(state) : change) };
  }

  #handle(event: RunEvent) {
    if (event.type === "run-end") {
      this.#endRun(event);
    } else if ("nodeId" in event) {
      this.#handleNode(event, this.labelOf(event.nodeId));
    }
  }

  #handleNode(
    event: Extract<RunEvent, { nodeId: string }>,
    label: string,
  ) {
    const { nodeId } = event;
    switch (event.type) {
      case "node-start":
        runState[nodeId] = { status: "running", input: event.input, output: "" };
        this.#write(`${label} started`);
        break;
      case "node-delta":
        this.#update(nodeId, ({ output }) => ({ output: output + event.text }));
        break;
      case "node-thinking":
        this.#update(nodeId, ({ thinking = "" }) => ({ thinking: thinking + event.text }));
        break;
      case "node-end":
        this.#endNode(event, label);
        break;
      case "node-retry":
        runState[nodeId] = { status: "running", input: runState[nodeId]?.input, output: "" };
        this.#write(`${label} failed (${event.error}). Retry ${event.attempt}…`, "error");
        break;
      case "node-waiting":
        this.#update(nodeId, { status: "waiting" });
        this.#write(`${label} is waiting for approval: ${event.message.split("\n")[0].slice(0, 80)}`);
        this.waitingVersion++;
        break;
      case "node-progress":
        // A node that waited for approval (an Agent's tool call) goes on working.
        if (runState[nodeId]?.status === "waiting") {
          this.#update(nodeId, { status: "running" });
        }

        this.#write(`${label}: ${event.text}`);
        break;
      case "node-tool-call":
        this.#update(nodeId, ({ toolCalls = [] }) => ({ toolCalls: [...toolCalls, event.call] }));
        this.log = [...this.log, toolCallEntry(label, event.call, this.#eventTime ?? now())];
        break;
      case "node-skip":
        runState[nodeId] = { status: "skipped", output: "" };
        this.#write(`${label} skipped`);
        break;
      case "node-error":
        this.#failNode(event, label);
        break;
    }
  }

  #endNode(
    {
      nodeId,
      output,
      meta,
      branch,
    }: RunEventOf<"node-end">,
    label: string,
  ) {
    const { input, thinking, toolCalls } = runState[nodeId] ?? {};

    runState[nodeId] = { status: "success", input, output, thinking, toolCalls, meta, branch };

    const failedItems =
      typeof meta?.failedItems === "number" ? `${meta.failedItems} of ${meta.items} items failed` : "";
    const note = [truncationNote(meta), failedItems].filter(Boolean).join(" ");

    this.#write(`${label} finished${note ? `. ${note}` : ""}`, note ? "error" : "success");

    const fallbacks = (meta?.fallbacks ?? []) as {
      from: string;
      to: string;
    }[];
    for (const { from, to } of fallbacks) {
      this.#write(`${label}: ${from} declined, so ${to} answered instead`);
    }
  }

  #failNode(
    {
      nodeId,
      error,
      handled,
      wentOn,
    }: RunEventOf<"node-error">,
    label: string,
  ) {
    const { input, toolCalls } = runState[nodeId] ?? {};

    runState[nodeId] = { status: "error", input, toolCalls, output: "", error };

    let what = label;
    if (wentOn) {
      runState[nodeId].wentOn = true;
      what = `${label} failed, going on without its result`;
    } else if (handled) {
      runState[nodeId].branch = ERROR_BRANCH;
      what = `${label} failed, continuing down its error branch`;
    }

    this.#write(`${what}: ${error}`, "error");
  }

  #endRun(event: RunEventOf<"run-end">) {
    this.outputs = event.outputs;
    if (event.ok) {
      const without = Object.keys(runState).filter((id) => runState[id].wentOn);
      const names = without.map((id) => this.labelOf(id)).join(", ");

      this.#write(names ? `Run complete, without: ${names}` : "Run complete", names ? "error" : "success");
    } else if (event.error) {
      this.#write(`Run stopped: ${event.error}`, "error");
    }
  }
}
