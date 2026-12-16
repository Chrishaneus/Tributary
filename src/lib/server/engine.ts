import type {
  ClaudeConfig,
  ConditionConfig,
  HttpConfig,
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

const HTTP_TIMEOUT_MS = 30_000;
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

  const timeout = AbortSignal.timeout(HTTP_TIMEOUT_MS);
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

/**
 * Runs a workflow and reports progress through `emit`.
 * Nodes run one at a time in dependency order. A node whose upstream branches
 * were all skipped (for example the untaken side of an "If") is skipped too.
 */
export async function runWorkflow(
  workflow: Workflow,
  triggerInput: string | undefined,
  emit: Emit,
  signal: AbortSignal,
): Promise<void> {
  const outputs = new Map<string, string>();
  /** For condition nodes: which handle ("true"/"false") carries data onward. */
  const branchTaken = new Map<string, string>();
  const finished = new Set<string>();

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
  const order: WorkflowNode[] = topologicalOrder(workflow);

  for (const node of order) {
    if (signal.aborted) {
      emit({ type: "run-end", ok: false, outputs: Object.fromEntries(outputs), error: "Run cancelled." });
      return;
    }

    const incoming = workflow.edges.filter((e) => e.target === node.id);
    const active = incoming.filter((e) => {
      if (!finished.has(e.source)) return false;
      const branch = branchTaken.get(e.source);
      return branch === undefined || e.sourceHandle === branch;
    });

    if (incoming.length > 0 && active.length === 0) {
      emit({ type: "node-skip", nodeId: node.id });
      continue;
    }

    const input = active.map((e) => outputs.get(e.source) ?? "").join("\n\n");
    emit({ type: "node-start", nodeId: node.id });

    try {
      const { data } = node;
      let output = "";
      let meta: Record<string, unknown> | undefined;

      switch (data.kind) {
        case "trigger": {
          const cfg = data.config as TriggerConfig;
          output = triggerInput !== undefined && triggerInput !== "" ? triggerInput : cfg.sampleInput;
          break;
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
          output = result.text;
          meta = result.meta;
          break;
        }
        case "http": {
          const result = await runHttp(data.config as HttpConfig, input, outputs, signal);
          output = result.text;
          meta = result.meta;
          break;
        }
        case "template": {
          const cfg = data.config as TemplateConfig;
          output = renderTemplate(cfg.template, input, outputs);
          break;
        }
        case "condition": {
          const passed = evaluateCondition(data.config as ConditionConfig, input);
          branchTaken.set(node.id, passed ? "true" : "false");
          output = input;
          meta = { branch: passed ? "true" : "false" };
          break;
        }
        case "output": {
          output = input;
          break;
        }
      }

      outputs.set(node.id, output);
      finished.add(node.id);
      emit({ type: "node-end", nodeId: node.id, output, meta });
    } catch (err) {
      const message = signal.aborted ? "Run cancelled." : describeClaudeError(err);
      emit({ type: "node-error", nodeId: node.id, error: message });
      emit({ type: "run-end", ok: false, outputs: Object.fromEntries(outputs), error: message });
      return;
    }
  }

  const finalOutputs: Record<string, string> = {};
  for (const node of workflow.nodes) {
    if (node.data.kind === "output" && outputs.has(node.id)) finalOutputs[node.id] = outputs.get(node.id)!;
  }
  emit({ type: "run-end", ok: true, outputs: finalOutputs });
}
