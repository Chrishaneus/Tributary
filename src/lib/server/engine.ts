import type {
  ClaudeConfig,
  ConditionConfig,
  HttpConfig,
  JsonConfig,
  SplitConfig,
  TemplateConfig,
  TriggerConfig,
  RunEvent,
  Workflow,
  WorkflowNode,
} from "#lib/types.ts";
import { topologicalOrder } from "#lib/graph.ts";
import { getPath } from "#lib/json.ts";
import { hasErrors, validateWorkflow } from "#lib/validate.ts";
import { describeClaudeError, runClaude } from "./claude";

const HTTP_DEFAULT_TIMEOUT_MS = 30_000;
/** Wait before retry n is 1 s, 2 s, 4 s, … */
const RETRY_BASE_DELAY_MS = 1000;
const HTTP_MAX_CHARS = 500_000;

type Emit = (event: RunEvent) => void;

/** Replaces `{{input}}` and `{{node.<id>}}` placeholders. Unknown node ids become empty strings. */
export function renderTemplate(template: string, input: string, outputs: Map<string, string>): string {
  return template.replace(/\{\{\s*(input|node\.([\w-]+))\s*\}\}/g, (_match, key: string, nodeId?: string) =>
    key === "input" ? input : (outputs.get(nodeId ?? "") ?? ""),
  );
}

export function evaluateCondition(config: ConditionConfig, input: string): boolean {
  if (config.mode === "field") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error("The input is not JSON, so the field can't be read. Set the upstream Claude node's output to JSON.");
    }
    const value = getPath(parsed, config.field);
    const actual = value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
    return config.caseSensitive ? actual === config.value : actual.toLowerCase() === config.value.toLowerCase();
  }
  const haystack = config.caseSensitive ? input : input.toLowerCase();
  const needle = config.caseSensitive ? config.value : config.value.toLowerCase();
  switch (config.mode) {
    case "contains":
      return haystack.includes(needle);
    case "equals":
      return haystack.trim() === needle.trim();
    case "regex":
      return new RegExp(config.value, config.caseSensitive ? "" : "i").test(input);
  }
}

async function runHttp(
  config: HttpConfig,
  input: string,
  outputs: Map<string, string>,
  signal: AbortSignal,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  const url = renderTemplate(config.url, input, outputs).trim();
  if (!/^https?:\/\//i.test(url)) throw new Error(`URL must start with http:// or https:// (got "${url}")`);

  let headers: Record<string, string> = {};
  if (config.headers.trim()) {
    try {
      headers = JSON.parse(renderTemplate(config.headers, input, outputs));
    } catch {
      throw new Error("Headers must be a JSON object, for example {\"Accept\": \"application/json\"}");
    }
  }
  const body = config.method === "GET" ? undefined : renderTemplate(config.body, input, outputs);

  // A node-level timeout, when set, arrives through `signal`; otherwise use the default.
  const timeout = AbortSignal.timeout(config.timeoutSeconds > 0 ? config.timeoutSeconds * 1000 + 1000 : HTTP_DEFAULT_TIMEOUT_MS);
  const res = await fetch(url, {
    method: config.method,
    headers,
    body,
    signal: AbortSignal.any([signal, timeout]),
  });
  let text = await res.text();
  const truncated = text.length > HTTP_MAX_CHARS;
  if (truncated) text = text.slice(0, HTTP_MAX_CHARS);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
  return { text, meta: { status: res.status, truncated, totalChars: truncated ? undefined : text.length } };
}

interface NodeResult {
  output: string;
  meta?: Record<string, unknown>;
  /** For If nodes: the handle ("true" / "false") that carries data onward. */
  branch?: "true" | "false";
}

/** Runs a single node on its input. */
async function executeNode(
  node: WorkflowNode,
  input: string,
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
): Promise<NodeResult> {
  const { data } = node;
  switch (data.kind) {
    case "trigger": {
      const cfg = data.config as TriggerConfig;
      return { output: triggerInput !== undefined && triggerInput !== "" ? triggerInput : cfg.sampleInput };
    }
    case "claude": {
      const cfg = data.config as ClaudeConfig;
      const prompt = renderTemplate(cfg.prompt, input, outputs);
      if (!prompt.trim()) throw new Error("The prompt is empty. Connect an input or write a prompt.");
      const result = await runClaude(
        cfg,
        prompt,
        renderTemplate(cfg.system, input, outputs),
        (text) => emit({ type: "node-delta", nodeId: node.id, text }),
        signal,
        (text) => emit({ type: "node-thinking", nodeId: node.id, text }),
      );
      return { output: result.text, meta: result.meta };
    }
    case "http": {
      const result = await runHttp(data.config as HttpConfig, input, outputs, signal);
      return { output: result.text, meta: result.meta };
    }
    case "template":
      return { output: renderTemplate((data.config as TemplateConfig).template, input, outputs) };
    case "condition": {
      const branch = evaluateCondition(data.config as ConditionConfig, input) ? "true" : "false";
      return { output: input, meta: { branch }, branch };
    }
    case "split":
      return splitItems(data.config as SplitConfig, input);
    case "json":
      return pickJson(data.config as JsonConfig, input);
    case "output":
      return { output: input };
  }
}

/** Turns text into a JSON list of items. Blank items are dropped and whitespace is trimmed. */
export function splitItems(config: SplitConfig, input: string): NodeResult {
  let items: unknown[];
  if (config.mode === "json") {
    try {
      items = JSON.parse(input);
    } catch {
      throw new Error("The input is not valid JSON.");
    }
    if (!Array.isArray(items)) throw new Error("The input is JSON but not a list.");
  } else {
    const parts = config.mode === "lines" ? input.split(/\r?\n/) : input.split(config.separator);
    items = parts.map((p) => p.trim()).filter(Boolean);
  }
  return { output: JSON.stringify(items), meta: { items: items.length } };
}

/** Parses JSON input and returns one field. Text values come out as plain text, others as JSON. */
export function pickJson(config: JsonConfig, input: string): NodeResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch {
    throw new Error("The input is not valid JSON.");
  }
  const value = getPath(parsed, config.path);
  if (value === undefined) throw new Error(`The input has no field "${config.path}".`);
  if (typeof value === "string") return { output: value };
  return { output: JSON.stringify(value, null, config.pretty ? 2 : undefined) };
}

class NodeTimeoutError extends Error {}

/**
 * Runs a node, applying its timeout and retry settings. Retries wait 1 s, 2 s, 4 s, … between attempts.
 * A cancelled run is never retried.
 */
async function executeWithRetries(
  node: WorkflowNode,
  input: string,
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
): Promise<NodeResult> {
  const { data } = node;
  const settings = data.kind === "claude" || data.kind === "http" ? (data.config as ClaudeConfig | HttpConfig) : undefined;
  const retries = settings?.retries ?? 0;
  const timeoutMs = (settings?.timeoutSeconds ?? 0) * 1000;

  for (let attempt = 0; ; attempt++) {
    const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const attemptSignal = timeout ? AbortSignal.any([signal, timeout]) : signal;
    try {
      return await executeNode(node, input, outputs, triggerInput, emit, attemptSignal);
    } catch (err) {
      if (signal.aborted) throw err;
      const error = timeout?.aborted ? new NodeTimeoutError(`Timed out after ${timeoutMs / 1000} seconds.`) : err;
      if (attempt >= retries) throw error;
      emit({ type: "node-retry", nodeId: node.id, attempt: attempt + 1, error: describeClaudeError(error) });
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
    }
  }
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new Error("Run cancelled."));
    });
  });
}

/**
 * Runs a workflow and reports progress through `emit`.
 * Each node starts as soon as everything feeding into it has finished, so independent branches run
 * at the same time. A node whose inputs were all skipped (for example the untaken side of an If) is
 * skipped too. If a node fails, the nodes still running are cancelled and the run stops.
 */
export async function runWorkflow(
  workflow: Workflow,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
): Promise<void> {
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

  const incomingOf = (id: string) => workflow.edges.filter((e) => e.target === id);

  function start(node: WorkflowNode, input: string) {
    emit({ type: "node-start", nodeId: node.id });
    const task = executeWithRetries(node, input, outputs, triggerInput, emit, runSignal).then(
      (result) => {
        outputs.set(node.id, result.output);
        if (result.branch) branchTaken.set(node.id, result.branch);
        finished.add(node.id);
        settled.add(node.id);
        emit({ type: "node-end", nodeId: node.id, output: result.output, meta: result.meta });
      },
      (err) => {
        let message: string;
        if (signal.aborted) message = "Run cancelled.";
        else if (failure) message = "Stopped because another node failed.";
        else message = failure = describeClaudeError(err);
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
          const branch = branchTaken.get(e.source);
          return branch === undefined || e.sourceHandle === branch;
        });
        if (incoming.length > 0 && active.length === 0) {
          settled.add(node.id);
          emit({ type: "node-skip", nodeId: node.id });
          continue;
        }
        start(node, active.map((e) => outputs.get(e.source) ?? "").join("\n\n"));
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
