// The workflow generator: a model reads a description (and, to change a workflow, the workflow) and
// replies with a workflow in the import format, or with questions. The reply is checked like an import
// and against the workflow checks; problems go back to the model to fix, a couple of times. Nothing is
// saved or run: the editor opens the result for the person to review.
import type { TextResult } from "#lib/server/engine/types.ts";
import { randomBytes } from "node:crypto";
import { DEFAULT_CLAUDE_MODEL, MOCK_CLAUDE } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { ACTING_KINDS, likelyKinds, NODE_GUIDE, REPLY_FORMAT, workflowFormat } from "#lib/server/generator/format.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { ensureEnvLoaded, SECRET_PREFIX } from "#lib/server/security/secrets.ts";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import { autoLayout } from "#lib/common/layout.ts";
import { NODE_DEFAULTS } from "#lib/common/node-catalog.ts";
import { isClaudeKind } from "#lib/common/providers.ts";
import { validateWorkflow } from "#lib/common/validation.ts";
import type { ClaudeConfig, Workflow, WorkflowNode } from "#lib/common/types.ts";

/** How many times problems are sent back to the model before the result is shown as it is. */
export const MAX_FIXES = 2;

export interface GenerateRequest {
  description: string;
  /** The provider and model to ask; empty for the defaults. */
  provider?: string;
  model?: string;
  /** To change a workflow instead of making one. */
  current?: Workflow;
  /** Answers to the model's earlier questions. */
  answers?: {
    question: string;
    answer: string;
  }[];
  /** Short instructions, for models with a small context: full details only for the kinds the description needs. */
  compact?: boolean;
}

/** What the generator is doing, as it happens: a status line, and the model's text as it arrives. */
export type GenerateEvent =
  | {
      type: "status";
      text: string;
    }
  | {
      type: "text";
      text: string;
    };

export interface ReviewNote {
  node: string;
  label: string;
  note: string;
}

export type GenerateResult =
  | {
      kind: "questions";
      questions: string[];
      meta: Record<string, unknown>;
    }
  | {
      kind: "workflow";
      workflow: Omit<Workflow, "id">;
      summary: string;
      review: ReviewNote[];
      /** Problems the model didn't fix; they show as the usual markers. */
      problems: string[];
      /** Secrets the workflow uses that aren't set. */
      missingSecrets: string[];
      /** How many times the model was asked. */
      attempts: number;
      meta: Record<string, unknown>;
    };

/** The names (never values) of the secrets set in the environment. */
export function secretNames(): string[] {
  ensureEnvLoaded();
  return Object.keys(process.env)
    .filter((k) => k.startsWith(SECRET_PREFIX) && process.env[k])
    .map((k) => k.slice(SECRET_PREFIX.length))
    .sort();
}

/**
 * The first JSON object in a reply: the whole reply, a fenced block, or an object inside prose. Throws
 * when there's none.
 */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // Look for an object inside.
  }

  for (let start = trimmed.indexOf("{"); start !== -1; start = trimmed.indexOf("{", start + 1)) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < trimmed.length; i++) {
      const character = trimmed[i];
      if (inString) {
        if (character === "\\") {
          i++;
        } else if (character === '"') {
          inString = false;
        }
      } else if (character === '"') {
        inString = true;
      } else if (character === "{") {
        depth++;
      } else if (character === "}" && --depth === 0) {
        try {
          return JSON.parse(trimmed.slice(start, i + 1));
        } catch {
          break;
        }
      }
    }
  }

  throw new SchemaError("The reply has no JSON object in it.");
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Turns the model's workflow into the import format, forgiving small slips: nodes with kind and config
 * at the top level, missing positions, edges without ids or with from/to.
 */
function normalize(raw: Record<string, unknown>): Record<string, unknown> {
  const nodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const edges = Array.isArray(raw.edges) ? raw.edges : [];
  return {
    name: raw.name,
    description: raw.description ?? "",
    nodes: nodes.map((n) => {
      if (!isObject(n)) return n;
      const data = isObject(n.data)
        ? n.data
        : { kind: n.kind, label: n.label, config: n.config, errorBranch: n.errorBranch };
      return { id: n.id, position: { x: 0, y: 0 }, data };
    }),
    edges: edges.map((e, i) => {
      if (!isObject(e)) return e;
      return {
        id: typeof e.id === "string" && e.id ? e.id : `e${i + 1}`,
        source: e.source ?? e.from,
        target: e.target ?? e.to,
        sourceHandle: e.sourceHandle ?? e.branch ?? null,
      };
    }),
  };
}

/** Problems that make the workflow unusable: the import checks first, then the workflow checks' errors. */
export function checkGenerated(raw: unknown): {
  workflow?: Workflow;
  problems: string[];
} {
  if (!isObject(raw)) return { problems: ["The workflow must be a JSON object."] };

  let workflow: Workflow;
  try {
    workflow = parseWorkflow(normalize(raw));
  } catch (err) {
    if (err instanceof SchemaError) return { problems: [err.message] };
    throw err;
  }

  const label = (id?: string) => workflow.nodes.find((n) => n.id === id)?.data.label ?? id;
  const problems = validateWorkflow(workflow)
    .filter((i) => i.severity === "error")
    .map((i) => (i.nodeId ? `${label(i.nodeId)} (${i.nodeId}): ${i.message}` : i.message));
  const ids = new Set(workflow.nodes.map((n) => n.id));
  for (const e of workflow.edges) {
    if (!ids.has(e.source) || !ids.has(e.target)) problems.push(`Edge ${e.id} connects a node that doesn't exist.`);
  }

  if (!workflow.nodes.some((n) => n.data.kind === "trigger")) {
    problems.push("Add a trigger node to start the workflow.");
  }

  return { workflow, problems: [...new Set(problems)] };
}

/** Every secret the workflow names, in settings ending in "Secret" and in {{secret.NAME}}. */
function secretsUsed(workflow: Workflow): string[] {
  const names = new Set<string>();
  for (const node of workflow.nodes) {
    for (const [key, value] of Object.entries(node.data.config as unknown as Record<string, unknown>)) {
      if (typeof value !== "string") continue;
      if (/Secret$/.test(key) && value.trim()) names.add(value.trim());
      for (const [, name] of value.matchAll(/\{\{\s*secret\.([A-Za-z0-9_]+)\s*\}\}/g)) names.add(name);
    }
  }

  return [...names].sort();
}

/** Nodes upstream of `id`. */
function upstream(workflow: Workflow, id: string): Set<string> {
  const seen = new Set<string>();
  const stack = [id];
  while (stack.length) {
    const current = stack.pop()!;
    for (const e of workflow.edges) {
      if (e.target === current && !seen.has(e.source)) {
        seen.add(e.source);
        stack.push(e.source);
      }
    }
  }

  return seen;
}

/** The model's review notes for nodes that exist, plus a note on each acting node without an approval before it. */
function reviewNotes(workflow: Workflow, raw: unknown): ReviewNote[] {
  const byId = new Map(workflow.nodes.map((n) => [n.id, n]));
  const notes: ReviewNote[] = [];
  for (const r of Array.isArray(raw) ? raw : []) {
    if (!isObject(r) || typeof r.note !== "string") continue;
    const node = byId.get(String(r.node));
    if (node) notes.push({ node: node.id, label: node.data.label, note: r.note });
  }

  for (const node of workflow.nodes) {
    if (!ACTING_KINDS.includes(node.data.kind)) continue;

    const before = upstream(workflow, node.id);
    if (![...before].some((id) => byId.get(id)?.data.kind === "approval")) {
      notes.push({
        node: node.id,
        label: node.data.label,
        note: "Sends or writes without an Approval step before it; add one if a person should check first.",
      });
    }
  }

  return notes;
}

/** Positions: kept for nodes the current workflow already has, laid out left to right for the rest. */
function layOut(workflow: Workflow, current?: Workflow): WorkflowNode[] {
  const laid = autoLayout(workflow.nodes, workflow.edges);
  const kept = new Map(current?.nodes.map((n) => [n.id, n.position]) ?? []);
  return workflow.nodes.map((n) => ({ ...n, position: kept.get(n.id) ?? laid.get(n.id) ?? n.position }));
}

/** A copy of a workflow for the model: no ids it doesn't need, no positions, no webhook token. */
function forModel(workflow: Workflow) {
  return {
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes.map((n) => {
      // Only the settings that differ from the defaults, as the format asks.
      const defaults = NODE_DEFAULTS[n.data.kind].config as unknown as Record<string, unknown>;
      const config = Object.fromEntries(
        Object.entries(n.data.config as unknown as Record<string, unknown>).filter(
          ([k, v]) => JSON.stringify(v) !== JSON.stringify(defaults[k]),
        ),
      );
      return {
        id: n.id,
        data: { kind: n.data.kind, label: n.data.label, config, ...(n.data.errorBranch ? { errorBranch: true } : {}) },
      };
    }),
    edges: workflow.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      sourceHandle: e.sourceHandle ?? null,
    })),
  };
}

function buildPrompt(request: GenerateRequest): string {
  const parts = [
    request.current
      ? "Change this workflow as the request below says. Keep the ids of the nodes you keep, and reply with the whole changed workflow."
      : "Make a workflow that does what the description below says.",
    "",
    "<description>",
    request.description.trim(),
    "</description>",
  ];

  if (request.current) {
    parts.push("", "<current-workflow>", JSON.stringify(forModel(request.current)), "</current-workflow>");
  }

  if (request.answers?.length) {
    parts.push("", "<answers>");
    for (const a of request.answers) parts.push(`Q: ${a.question}`, `A: ${a.answer}`);
    parts.push("</answers>", "Use these answers; don't ask again.");
  }

  return parts.join("\n");
}

/** Mock mode's model: questions for a very short description, otherwise a small workflow that follows it. */
function mockReply(request: GenerateRequest): string {
  if (request.description.trim().split(/\s+/).length < 3 && !request.answers?.length) {
    return JSON.stringify({ questions: ["What should the workflow do with its input?"] });
  }

  if (request.current) {
    const changed = forModel(request.current);
    const first = changed.nodes.find((n) => n.data.kind !== "trigger" && n.data.kind !== "output");
    if (first) first.data.label = `${first.data.label} (changed)`;

    const trigger = changed.nodes.find((n) => n.data.kind === "trigger");
    changed.nodes.push({ id: "mock-extra", data: { kind: "output", label: "Extra", config: { label: "Extra" } } });

    if (trigger) {
      changed.edges.push({ id: "mock-extra-edge", source: trigger.id, target: "mock-extra", sourceHandle: null });
    }

    return JSON.stringify({
      workflow: changed,
      summary: "Mock change: renamed a node and added an output.",
      review: [],
    });
  }

  return `Here it is:\n\n\`\`\`json\n${JSON.stringify({
    workflow: {
      name: request.description.trim().slice(0, 40),
      description: request.description.trim(),
      nodes: [
        { id: "trigger", data: { kind: "trigger", label: "Start", config: { sampleInput: "Example input" } } },
        {
          id: "work",
          data: {
            kind: "claude",
            label: "Do the work",
            config: { prompt: `${request.description.trim()}\n\n{{input}}` },
          },
        },
        { id: "result", data: { kind: "output", label: "Result", config: { label: "Result" } } },
      ],
      edges: [
        { id: "e1", source: "trigger", target: "work", sourceHandle: null },
        { id: "e2", source: "work", target: "result", sourceHandle: null },
      ],
    },
    summary: "Mock: asks the model to do what the description says with the input.",
    review: [{ node: "work", note: "Check the prompt." }],
  })}\n\`\`\``;
}

/** Asks the model once, passing its text on as it arrives; returns its reply text and usage. */
async function ask({
  request,
  prompt,
  system,
  signal,
  onText = () => {},
}: {
  request: GenerateRequest;
  prompt: string;
  system: string;
  signal: AbortSignal;
  onText?: (delta: string) => void;
}): Promise<TextResult> {
  if (MOCK_CLAUDE) {
    const text = request.description === "explain" ? prompt : mockReply(request);
    for (let i = 0; i < text.length; i += 80) onText(text.slice(i, i + 80));
    return { text, meta: { mock: true } };
  }

  const provider = await resolveProvider(request.provider ?? "");
  const model =
    request.model?.trim() || (isClaudeKind(provider.kind) ? DEFAULT_CLAUDE_MODEL : (provider.defaultModel ?? ""));
  const config: ClaudeConfig = {
    ...NODE_DEFAULTS.claude.config,
    provider: provider.id,
    model,
    effort: "medium",
    maxTokens: 32_000,
  };

  return runClaude({ config, prompt, system, onText, signal });
}

const addUsage = (a: Record<string, unknown>, b: Record<string, unknown>) => ({
  ...b,
  inputTokens: Number(a.inputTokens ?? 0) + Number(b.inputTokens ?? 0),
  outputTokens: Number(a.outputTokens ?? 0) + Number(b.outputTokens ?? 0),
});

/** Generates a workflow, or a change to one, from a description. */
export async function generateWorkflow(
  request: GenerateRequest,
  signal: AbortSignal,
  onEvent: (event: GenerateEvent) => void = () => {},
): Promise<GenerateResult> {
  if (!request.description.trim()) throw new Error("Describe what the workflow should do.");

  const only = request.compact
    ? likelyKinds(
        `${request.description} ${request.answers?.map((a) => a.answer).join(" ") ?? ""}`,
        request.current?.nodes.map((n) => n.data.kind),
      )
    : undefined;

  const system = `${workflowFormat(secretNames(), { only })}\n${REPLY_FORMAT}`;
  const firstPrompt = buildPrompt(request);
  let prompt = firstPrompt;
  let meta: Record<string, unknown> = {};
  let last: {
    workflow?: Workflow;
    problems: string[];
    reply?: Record<string, unknown>;
  } = { problems: [] };
  let attempts = 0;

  for (let attempt = 1; attempt <= MAX_FIXES + 1; attempt++) {
    attempts = attempt;
    onEvent({
      type: "status",
      text:
        attempt === 1
          ? "Asking the model…"
          : `Asking the model to fix ${last.problems.length} problem${last.problems.length === 1 ? "" : "s"} (round ${attempt - 1} of ${MAX_FIXES})…`,
    });

    const answer = await ask({ request, prompt, system, signal, onText: (text) => onEvent({ type: "text", text }) });
    meta = addUsage(meta, answer.meta);

    let reply: unknown;
    try {
      reply = extractJson(answer.text);
    } catch (err) {
      last = { problems: [(err as Error).message] };
      prompt = `${firstPrompt}\n\nYour previous reply had no JSON object. Reply with one JSON object only, as the format says.`;
      continue;
    }

    if (isObject(reply) && Array.isArray(reply.questions) && reply.questions.length && !reply.workflow) {
      return { kind: "questions", questions: reply.questions.map(String).slice(0, 5), meta };
    }

    const raw = isObject(reply) && isObject(reply.workflow) ? reply.workflow : reply;
    last = { ...checkGenerated(raw), reply: isObject(reply) ? reply : undefined };
    if (!last.problems.length) break;

    if (attempt <= MAX_FIXES) {
      prompt = `${firstPrompt}\n\nYour previous reply:\n${JSON.stringify(raw)}\n\nIt has these problems:\n${last.problems
        .map((p) => `- ${p}`)
        .join("\n")}\n\nReply with the corrected JSON object, in the same form.`;
    }
  }

  if (!last.workflow) {
    throw new Error(`The model didn't return a workflow this app can open: ${last.problems.join(" ")}`);
  }

  const { schedule: _s, mcp: _m, webhook: _w, id: _id, ...workflow } = last.workflow;
  const nodes = layOut(last.workflow, request.current);
  const known = new Set(secretNames());
  return {
    kind: "workflow",
    workflow: { ...workflow, nodes },
    summary: typeof last.reply?.summary === "string" ? last.reply.summary : "",
    review: reviewNotes(last.workflow, last.reply?.review),
    problems: last.problems,
    missingSecrets: secretsUsed(last.workflow).filter((name) => !known.has(name)),
    attempts,
    meta,
  };
}

/** A plain-language summary of what a workflow does, from the model. */
export async function explainWorkflow({
  workflow,
  options,
  signal,
  onText = () => {},
}: {
  workflow: Workflow;
  options: {
    provider?: string;
    model?: string;
  };
  signal: AbortSignal;
  onText?: (delta: string) => void;
}): Promise<TextResult> {
  const kinds = [...new Set(workflow.nodes.map((n) => n.data.kind))];

  if (MOCK_CLAUDE) {
    const steps = workflow.nodes.filter((n) => n.data.kind !== "trigger").map((n) => n.data.label);
    const text = `Mock: this workflow runs ${steps.join(", then ") || "nothing yet"}.`;
    onText(text);
    return { text, meta: { mock: true } };
  }

  const system = [
    "You explain automation workflows to the person who uses them, in plain language: two to four sentences on what the workflow does, what it starts from and what it produces, and anything it sends or changes. No lists, no headings, no node ids.",
    "",
    "The node kinds it uses:",
    ...kinds.map((k) => `- ${k}: ${NODE_GUIDE[k]}`),
  ].join("\n");

  const prompt = `<workflow>\n${JSON.stringify(forModel(workflow))}\n</workflow>`;
  const answer = await ask({ request: { description: "explain", ...options }, prompt, system, signal, onText });
  return { text: answer.text.trim(), meta: answer.meta };
}

/**
 * Checks a workflow an MCP client's model wrote, lays it out and saves it as a new workflow, switched
 * off: no webhook, schedule or MCP offer. A reply in the generator's form ({ workflow, … }) works too.
 */
export async function createFromClient(
  raw: unknown,
  save: (workflow: Workflow) => Promise<Workflow>,
): Promise<
  | {
      ok: true;
      workflow: Workflow;
    }
  | {
      ok: false;
      problems: string[];
    }
> {
  const inner = isObject(raw) && isObject(raw.workflow) && !("nodes" in raw) ? raw.workflow : raw;
  const { workflow, problems } = checkGenerated(inner);
  if (!workflow || problems.length) return { ok: false, problems };

  const { schedule: _s, mcp: _m, webhook: _w, ...rest } = workflow;
  const id = `wf-${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const saved = await save({ ...rest, id, nodes: layOut(workflow) });
  return { ok: true, workflow: saved };
}
