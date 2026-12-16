import { previewOf } from "#lib/shared/types.ts";
import type {
  ConditionConfig,
  HttpConfig,
  JsonConfig,
  FilterConfig,
  MergeConfig,
  SplitConfig,
  RunEvent,
  Workflow,
  WorkflowNode,
} from "#lib/shared/types.ts";
import { topologicalOrder } from "#lib/shared/graph.ts";
import { getPath } from "#lib/shared/json.ts";
import { hasErrors, validateWorkflow } from "#lib/shared/validation.ts";
import { describeClaudeError, runClaude } from "#lib/server/claude/client.ts";
import { guardedFetch } from "#lib/server/security/network-guard.ts";
import { CHROMIUM_PATH } from "$app/env/private";
import { runBrowser } from "#lib/server/nodes/browser.ts";
import { runGit } from "#lib/server/nodes/git.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import { htmlToText } from "#lib/server/nodes/html-text.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";

const HTTP_DEFAULT_TIMEOUT_MS = 30_000;
/** Wait before retry n is 1 s, 2 s, 4 s, … */
const RETRY_BASE_DELAY_MS = 1000;
const HTTP_MAX_CHARS = 500_000;

type Emit = (event: RunEvent) => void;

/** Values for `{{item}}` and `{{index}}` while a node runs once per list item. */
export type ItemVars = { item: string; index: string };

/**
 * Replaces `{{input}}`, `{{node.<id>}}`, and (in "once per item" mode) `{{item}}` and `{{index}}`.
 * Unknown node ids become empty strings; `{{item}}` outside that mode is left as written.
 */
export function renderTemplate(template: string, input: string, outputs: Map<string, string>, vars?: ItemVars): string {
  return template.replace(/\{\{\s*(input|item|index|node\.([\w-]+))\s*\}\}/g, (match, key: string, nodeId?: string) => {
    if (key === "input") return input;
    if (key === "item" || key === "index") return vars ? vars[key] : match;
    return outputs.get(nodeId ?? "") ?? "";
  });
}

export function evaluateCondition(config: ConditionConfig, input: string): boolean {
  if (config.mode === "field") {
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch {
      throw new Error(
        "The input is not JSON, so the field can't be read. Set the upstream Claude node's output to JSON.",
      );
    }
    const value = getPath(parsed, config.field);
    const actual =
      value === undefined || value === null ? "" : typeof value === "object" ? JSON.stringify(value) : String(value);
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
  vars?: ItemVars,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  // Secrets are filled in last, and error messages quote the URL as written, so values never show up
  // in run logs or history.
  const urlWithoutSecrets = renderTemplate(config.url, input, outputs, vars).trim();
  if (!/^(https?:\/\/|\{\{\s*secret\.)/i.test(urlWithoutSecrets)) {
    throw new Error(`URL must start with http:// or https:// (got "${urlWithoutSecrets}")`);
  }
  const url = fillSecrets(urlWithoutSecrets);
  try {
    new URL(url);
  } catch {
    throw new Error(`"${urlWithoutSecrets}" isn't a valid URL.`);
  }

  let headers: Record<string, string> = {};
  if (config.headers.trim()) {
    try {
      headers = JSON.parse(renderTemplate(config.headers, input, outputs, vars));
    } catch {
      throw new Error('Headers must be a JSON object, for example {"Accept": "application/json"}');
    }
    headers = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, fillSecrets(String(v))]));
  }
  const body = config.method === "GET" ? undefined : fillSecrets(renderTemplate(config.body, input, outputs, vars));

  // A node-level timeout, when set, arrives through `signal`; otherwise use the default.
  const timeout = AbortSignal.timeout(
    config.timeoutSeconds > 0 ? config.timeoutSeconds * 1000 + 1000 : HTTP_DEFAULT_TIMEOUT_MS,
  );
  const res = await guardedFetch(
    url,
    { method: config.method, headers, body, signal: AbortSignal.any([signal, timeout]) },
    netPolicy(),
  );
  let text = await res.text();
  const receivedChars = text.length;
  const truncated = receivedChars > HTTP_MAX_CHARS;
  if (truncated) text = text.slice(0, HTTP_MAX_CHARS);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}: ${text.slice(0, 300)}`);
  const isHtml = /html/i.test(res.headers.get("content-type") ?? "") || /^\s*<(!doctype html|html)/i.test(text);
  if (config.extractText && isHtml) {
    const extracted = htmlToText(text);
    return {
      text: extracted,
      meta: { status: res.status, truncated, receivedChars, keptChars: HTTP_MAX_CHARS, textChars: extracted.length },
    };
  }
  return { text, meta: { status: res.status, truncated, receivedChars, keptChars: HTTP_MAX_CHARS } };
}

/** One connected input of a node: which node it came from, and what that node produced. */
export interface NodeInput {
  nodeId: string;
  label: string;
  output: string;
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
  inputs: NodeInput[],
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
  vars?: ItemVars,
): Promise<NodeResult> {
  const { data } = node;
  // In "once per item" mode, partial text from several items would interleave, so it isn't streamed.
  const stream = (type: "node-delta" | "node-thinking") => (text: string) =>
    vars ? undefined : emit({ type, nodeId: node.id, text });
  switch (data.kind) {
    case "trigger": {
      const cfg = data.config;
      return { output: triggerInput !== undefined && triggerInput !== "" ? triggerInput : cfg.sampleInput };
    }
    case "claude": {
      const cfg = data.config;
      const prompt = renderTemplate(cfg.prompt, input, outputs, vars);
      if (!prompt.trim()) throw new Error("The prompt is empty. Connect an input or write a prompt.");
      const result = await runClaude(
        cfg,
        prompt,
        renderTemplate(cfg.system, input, outputs, vars),
        stream("node-delta"),
        signal,
        stream("node-thinking"),
      );
      return { output: result.text, meta: result.meta };
    }
    case "http": {
      const result = await runHttp(data.config, input, outputs, signal, vars);
      return { output: result.text, meta: result.meta };
    }
    case "git": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, outputs, vars);
      const result = await runGit(
        {
          provider: c.provider,
          action: c.action,
          baseUrl: fill(c.baseUrl),
          repo: fill(c.repo),
          path: fill(c.path),
          ref: fill(c.ref),
          number: fill(c.number),
          title: fill(c.title),
          body: fill(c.body),
          tokenSecret: c.tokenSecret,
        },
        signal,
        netPolicy(),
      );
      return { output: result.text, meta: result.meta };
    }
    case "browser": {
      const c = data.config;
      const fill = (text: string) => renderTemplate(text, input, outputs, vars);
      const result = await runBrowser(
        { url: fill(c.url), action: c.action, selector: fill(c.selector), waitFor: fill(c.waitFor) },
        signal,
        netPolicy(),
        CHROMIUM_PATH,
      );
      return { output: result.text, meta: result.meta };
    }
    case "template":
      return { output: renderTemplate(data.config.template, input, outputs, vars) };
    case "condition": {
      const branch = evaluateCondition(data.config, input) ? "true" : "false";
      return { output: input, meta: { branch }, branch };
    }
    case "split":
      return splitItems(data.config, input);
    case "json":
      return pickJson(data.config, input);
    case "merge":
      return mergeInputs(data.config, inputs);
    case "filter":
      return filterItems(data.config, input);
    case "wait":
      await sleep(data.config.seconds * 1000, signal);
      return { output: input, meta: { waitedSeconds: data.config.seconds } };
    case "output":
      return { output: input };
  }
}

/** Keeps the items of a JSON list that pass (or fail) the If-node test in `config`. */
export function filterItems(config: FilterConfig, input: string): NodeResult {
  let items: unknown;
  try {
    items = JSON.parse(input);
  } catch {
    throw new Error("Filter needs a JSON list as input. Put a Split node before it.");
  }
  if (!Array.isArray(items)) throw new Error("Filter needs a JSON list as input, not a single value.");
  const kept = items.filter((item) => {
    // Text items are tested as text; objects as JSON, so "JSON field" mode can read their fields.
    const passed = evaluateCondition(config, typeof item === "string" ? item : JSON.stringify(item));
    return config.keep === "matching" ? passed : !passed;
  });
  return { output: JSON.stringify(kept, null, 2), meta: { kept: kept.length, total: items.length } };
}

/** JSON outputs go in as values, everything else as text. */
function asValue(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/** Combines a node's inputs into one output. Names that repeat get " (2)", " (3)" and so on. */
export function mergeInputs(config: MergeConfig, inputs: NodeInput[]): NodeResult {
  switch (config.mode) {
    case "text":
      return { output: inputs.map((i) => i.output).join(config.separator) };
    case "list":
      return {
        output: JSON.stringify(
          inputs.map((i) => asValue(i.output)),
          null,
          2,
        ),
      };
    case "object": {
      const merged: Record<string, unknown> = {};
      for (const input of inputs) {
        let key = input.label;
        for (let n = 2; key in merged; n++) key = `${input.label} (${n})`;
        merged[key] = asValue(input.output);
      }
      return { output: JSON.stringify(merged, null, 2) };
    }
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
  inputs: NodeInput[],
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
  vars?: ItemVars,
): Promise<NodeResult> {
  const { data } = node;
  const settings = data.kind === "claude" || data.kind === "http" || data.kind === "browser" ? data.config : undefined;
  const retries = settings?.retries ?? 0;
  const timeoutMs = (settings?.timeoutSeconds ?? 0) * 1000;

  for (let attempt = 0; ; attempt++) {
    const timeout = timeoutMs > 0 ? AbortSignal.timeout(timeoutMs) : undefined;
    const attemptSignal = timeout ? AbortSignal.any([signal, timeout]) : signal;
    try {
      return await executeNode(node, input, inputs, outputs, triggerInput, emit, attemptSignal, vars);
    } catch (err) {
      if (signal.aborted) throw err;
      const error = timeout?.aborted ? new NodeTimeoutError(`Timed out after ${timeoutMs / 1000} seconds.`) : err;
      if (attempt >= retries) throw error;
      emit({ type: "node-retry", nodeId: node.id, attempt: attempt + 1, error: describeClaudeError(error) });
      await sleep(RETRY_BASE_DELAY_MS * 2 ** attempt, signal);
    }
  }
}

/** How many list items a "once per item" node processes at the same time. */
const ITEM_CONCURRENCY = 3;

/** Whether a node is set to run once per item of a JSON list input. */
export function runsPerItem(node: WorkflowNode): boolean {
  const { kind, config } = node.data;
  return (
    (kind === "claude" || kind === "http" || kind === "template") && Boolean((config as { forEach?: boolean }).forEach)
  );
}

/**
 * Runs a node once per item of its JSON list input and outputs a JSON list of the results, in order.
 * Token counts from Claude calls are added up across items.
 */
async function executeForEach(
  node: WorkflowNode,
  input: string,
  inputs: NodeInput[],
  outputs: Map<string, string>,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
): Promise<NodeResult> {
  let items: unknown;
  try {
    items = JSON.parse(input);
  } catch {
    throw new Error('"Run once per item" needs a JSON list as input. Put a Split node before this one.');
  }
  if (!Array.isArray(items)) throw new Error('"Run once per item" needs a JSON list as input, not a single value.');

  const results: unknown[] = new Array(items.length);
  const metas: (Record<string, unknown> | undefined)[] = [];
  let next = 0;
  let done = 0;
  const worker = async () => {
    while (next < items.length) {
      const index = next++;
      const item = items[index];
      const vars = { item: typeof item === "string" ? item : JSON.stringify(item), index: String(index) };
      const result = await executeWithRetries(node, input, inputs, outputs, triggerInput, emit, signal, vars);
      results[index] = parseIfJson(node, result.output);
      metas.push(result.meta);
      done++;
      emit({ type: "node-delta", nodeId: node.id, text: `Item ${done} of ${items.length} done\n` });
    }
  };
  await Promise.all(Array.from({ length: Math.min(ITEM_CONCURRENCY, items.length) }, worker));

  const sum = (key: string) =>
    metas.reduce((total, m) => total + (typeof m?.[key] === "number" ? (m[key] as number) : 0), 0);
  const model = metas.find((m) => typeof m?.model === "string")?.model;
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
            ...(metas.some((m) => m?.mock) ? { mock: true } : {}),
          }
        : {}),
    },
  };
}

/** Claude JSON replies go into the result list as objects, not as quoted strings. */
function parseIfJson(node: WorkflowNode, output: string): unknown {
  if (node.data.kind !== "claude" || node.data.config.outputFormat !== "json") return output;
  try {
    return JSON.parse(output);
  } catch {
    return output;
  }
}

/** Waits `ms`, or rejects as soon as the run is cancelled (including when it already was). */
function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new Error("Run cancelled."));
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error("Run cancelled."));
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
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

  function start(node: WorkflowNode, inputs: NodeInput[]) {
    const input = inputs.map((i) => i.output).join("\n\n");
    emit({ type: "node-start", nodeId: node.id, input: previewOf(input) });
    const execute = runsPerItem(node) ? executeForEach : executeWithRetries;
    const task = execute(node, input, inputs, outputs, triggerInput, emit, runSignal).then(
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

/** Runs a workflow without streaming and returns the final results, for webhook calls. */
export async function runToCompletion(
  workflow: Workflow,
  input: string,
  signal: AbortSignal,
  observe: Emit = () => {},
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
  );
  const results: Record<string, string> = {};
  for (const [nodeId, output] of Object.entries(end?.outputs ?? {})) {
    const node = workflow.nodes.find((n) => n.id === nodeId);
    const label = node?.data.kind === "output" ? (node.data.config as { label: string }).label : "";
    results[label && !(label in results) ? label : nodeId] = output;
  }
  return { ok: end?.ok ?? false, results, ...(end?.error ? { error: end.error } : {}) };
}
