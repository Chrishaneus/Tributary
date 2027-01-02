// The workflow generator: a model reads a description (and, to change a workflow, the workflow) and
// replies with a workflow in the import format, or with questions. The reply is checked like an import
// and against the workflow checks; problems go back to the model to fix, a couple of times. Nothing is
// saved or run: the editor opens the result for the person to review.
import type { Attempt } from "#lib/server/generator/types.ts";
import type {
  GenerateRequest,
  GenerateEvent,
  ReviewNote,
  GenerateResult,
  ClaudeConfig,
  Workflow,
  WorkflowNode,
} from "#lib/common/types";
import type { TextResult } from "#lib/server/engine/types.ts";
import { randomBytes } from "node:crypto";
import { DEFAULT_CLAUDE_MODEL, MOCK_CLAUDE } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { ACTING_KINDS, likelyKinds, NODE_GUIDE, REPLY_FORMAT, workflowFormat } from "#lib/server/generator/format.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { SECRET_PREFIX } from "#lib/common/constants";
import { ensureEnvLoaded } from "#lib/server/security";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import { connectionsOf, upstreamOf, autoLayout } from "#lib/common/nodes";
import { NODE_DEFAULTS } from "#lib/common/constants";
import { totalEstimate } from "#lib/common/models/pricing.ts";
import { isClaudeKind } from "#lib/common/providers";
import { validateWorkflow } from "#lib/common/validation/validate-workflow.ts";

/** How many times problems are sent back to the model before the result is shown as it is. */
export const MAX_FIXES = 2;

/** The names (never values) of the secrets set in the environment. */
export function secretNames(): string[] {
  ensureEnvLoaded();
  return Object.keys(process.env)
    .filter((name) => name.startsWith(SECRET_PREFIX) && process.env[name])
    .map((name) => name.slice(SECRET_PREFIX.length))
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

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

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
    nodes: nodes.map((node) => {
      if (!isObject(node)) {
        return node;
      }

      const data = isObject(node.data)
        ? node.data
        : {
            kind: node.kind,
            label: node.label,
            config: node.config,
            errorBranch: node.errorBranch,
            goOnAfterFailure: node.goOnAfterFailure,
          };

      return { id: node.id, position: { x: 0, y: 0 }, data };
    }),
    edges: edges.map((edge, i) => {
      if (!isObject(edge)) {
        return edge;
      }

      return {
        id: typeof edge.id === "string" && edge.id ? edge.id : `e${i + 1}`,
        source: edge.source ?? edge.from,
        target: edge.target ?? edge.to,
        sourceHandle: edge.sourceHandle ?? edge.branch ?? null,
      };
    }),
  };
}

/** Problems that make the workflow unusable: the import checks first, then the workflow checks' errors. */
export function checkGenerated(raw: unknown): {
  workflow?: Workflow;
  problems: string[];
} {
  if (!isObject(raw)) {
    return { problems: ["The workflow must be a JSON object."] };
  }

  let workflow: Workflow;
  try {
    workflow = parseWorkflow(normalize(raw));
  } catch (error) {
    if (error instanceof SchemaError) {
      return { problems: [error.message] };
    }

    throw error;
  }

  const label = (id?: string) => workflow.nodes.find((node) => node.id === id)?.data.label ?? id;
  const problems = validateWorkflow(workflow)
    .filter((issue) => issue.severity === "error")
    .map((issue) => (issue.nodeId ? `${label(issue.nodeId)} (${issue.nodeId}): ${issue.message}` : issue.message));
  const ids = new Set(workflow.nodes.map((node) => node.id));
  for (const edge of workflow.edges) {
    if (!ids.has(edge.source) || !ids.has(edge.target)) {
      problems.push(`Edge ${edge.id} connects a node that doesn't exist.`);
    }
  }

  if (!workflow.nodes.some((node) => node.data.kind === "trigger")) {
    problems.push("Add a trigger node to start the workflow.");
  }

  return { workflow, problems: [...new Set(problems)] };
}

/** Every secret the workflow names, in settings ending in "Secret" and in {{secret.NAME}}. */
function secretsUsed(workflow: Workflow): string[] {
  const names = new Set<string>();
  for (const node of workflow.nodes) {
    for (const [key, value] of Object.entries(node.data.config as unknown as Record<string, unknown>)) {
      if (typeof value !== "string") {
        continue;
      }

      if (/Secret$/.test(key) && value.trim()) {
        names.add(value.trim());
      }

      for (const [, name] of value.matchAll(/\{\{\s*secret\.([A-Za-z0-9_]+)\s*\}\}/g)) {
        names.add(name);
      }
    }
  }

  return [...names].sort();
}

/** The model's review notes for nodes that exist, plus a note on each acting node without an approval before it. */
function reviewNotes(
  workflow: Workflow,
  raw: unknown,
): ReviewNote[] {
  const byId = new Map(workflow.nodes.map((node) => [node.id, node]));
  const notes: ReviewNote[] = [];
  for (const entry of Array.isArray(raw) ? raw : []) {
    if (!isObject(entry) || typeof entry.note !== "string") {
      continue;
    }

    const node = byId.get(String(entry.node));
    if (node) {
      notes.push({
        node: node.id,
        label: node.data.label,
        note: entry.note,
      });
    }
  }

  const connections = connectionsOf(workflow);
  for (const node of workflow.nodes) {
    if (!ACTING_KINDS.includes(node.data.kind)) {
      continue;
    }

    const before = upstreamOf(connections, node.id);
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
function layOut(
  workflow: Workflow,
  current?: Workflow,
): WorkflowNode[] {
  const laid = autoLayout(workflow.nodes, workflow.edges);
  const kept = new Map(current?.nodes.map((node) => [node.id, node.position]) ?? []);

  return workflow.nodes.map((node) => ({ ...node, position: kept.get(node.id) ?? laid.get(node.id) ?? node.position }));
}

/** A copy of a workflow for the model: no ids it doesn't need, no positions, no webhook token. */
function forModel(workflow: Workflow) {
  return {
    name: workflow.name,
    description: workflow.description,
    nodes: workflow.nodes.map((node) => {
      // Only the settings that differ from the defaults, as the format asks.
      const defaults = NODE_DEFAULTS[node.data.kind].config as unknown as Record<string, unknown>;
      const config = Object.fromEntries(
        Object.entries(node.data.config as unknown as Record<string, unknown>).filter(
          ([key, value]) => JSON.stringify(value) !== JSON.stringify(defaults[key]),
        ),
      );

      return {
        id: node.id,
        data: {
          kind: node.data.kind,
          label: node.data.label,
          config,
          ...(node.data.errorBranch ? { errorBranch: true } : {}),
          ...(node.data.goOnAfterFailure ? { goOnAfterFailure: true } : {}),
        },
      };
    }),
    edges: workflow.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      sourceHandle: edge.sourceHandle ?? null,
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
    for (const answered of request.answers) {
      parts.push(`Q: ${answered.question}`, `A: ${answered.answer}`);
    }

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
    const first = changed.nodes.find((node) => node.data.kind !== "trigger" && node.data.kind !== "output");
    if (first) {
      first.data.label = `${first.data.label} (changed)`;
    }

    const trigger = changed.nodes.find((node) => node.data.kind === "trigger");

    changed.nodes.push({
      id: "mock-extra",
      data: { kind: "output", label: "Extra", config: { label: "Extra" } },
    });

    if (trigger) {
      changed.edges.push({
        id: "mock-extra-edge",
        source: trigger.id,
        target: "mock-extra",
        sourceHandle: null,
      });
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
    for (let i = 0; i < text.length; i += 80) {
      onText(text.slice(i, i + 80));
    }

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

  return runClaude({
    config,
    prompt,
    system,
    onText,
    signal,
  });
}

const addUsage = (
  first: Record<string, unknown>,
  second: Record<string, unknown>,
) => ({
  ...second,
  inputTokens: Number(first.inputTokens ?? 0) + Number(second.inputTokens ?? 0),
  outputTokens: Number(first.outputTokens ?? 0) + Number(second.outputTokens ?? 0),
  ...totalEstimate([first, second]),
});

/** The node kinds to describe to the model: all of them, or the likely ones when the prompt has to be short. */
const kindsFor = (request: GenerateRequest) =>
  request.compact
    ? likelyKinds(
        `${request.description} ${request.answers?.map((answer) => answer.answer).join(" ") ?? ""}`,
        request.current?.nodes.map((node) => node.data.kind),
      )
    : undefined;

const statusOf = (
  attempt: number,
  problems: number,
) =>
  attempt === 1
    ? "Asking the model…"
    : `Asking the model to fix ${problems} problem${problems === 1 ? "" : "s"} (round ${attempt - 1} of ${MAX_FIXES})…`;

/** A workflow the model made, without what it may not set, and with what the person should look at. */
function generated(
  {
    workflow,
    problems,
    reply,
  }: Attempt & { workflow: Workflow },
  request: GenerateRequest,
) {
  const { schedule: _s, messages: _t, mcp: _m, webhook: _w, id: _id, ...rest } = workflow;
  const nodes = layOut(workflow, request.current);
  const known = new Set(secretNames());

  return {
    kind: "workflow" as const,
    workflow: { ...rest, nodes },
    summary: typeof reply?.summary === "string" ? reply.summary : "",
    review: reviewNotes(workflow, reply?.review),
    problems,
    missingSecrets: secretsUsed(workflow).filter((name) => !known.has(name)),
  };
}

/** Generates a workflow, or a change to one, from a description. */
export async function generateWorkflow(
  request: GenerateRequest,
  signal: AbortSignal,
  onEvent: (event: GenerateEvent) => void = () => {},
): Promise<GenerateResult> {
  if (!request.description.trim()) {
    throw new Error("Describe what the workflow should do.");
  }

  const system = `${workflowFormat(secretNames(), { only: kindsFor(request) })}\n${REPLY_FORMAT}`;
  const firstPrompt = buildPrompt(request);
  let prompt = firstPrompt;
  let meta: Record<string, unknown> = {};
  let last: Attempt = { problems: [] };
  let attempts = 0;

  for (let attempt = 1; attempt <= MAX_FIXES + 1; attempt++) {
    attempts = attempt;
    onEvent({
      type: "status",
      text: statusOf(attempt, last.problems.length),
    });

    const answer = await ask({
      request,
      prompt,
      system,
      signal,
      onText: (text) =>
        onEvent({
          type: "text",
          text,
        }),
    });

    meta = addUsage(meta, answer.meta);

    let reply: unknown;
    try {
      reply = extractJson(answer.text);
    } catch (error) {
      last = { problems: [(error as Error).message] };
      prompt = `${firstPrompt}\n\nYour previous reply had no JSON object. Reply with one JSON object only, as the format says.`;
      continue;
    }

    if (
      isObject(reply) &&
      Array.isArray(reply.questions) &&
      reply.questions.length &&
      !reply.workflow
    ) {
      return { kind: "questions", questions: reply.questions.map(String).slice(0, 5), meta };
    }

    const raw = isObject(reply) && isObject(reply.workflow) ? reply.workflow : reply;

    last = { ...checkGenerated(raw), reply: isObject(reply) ? reply : undefined };
    if (!last.problems.length) {
      break;
    }

    if (attempt <= MAX_FIXES) {
      prompt = `${firstPrompt}\n\nYour previous reply:\n${JSON.stringify(raw)}\n\nIt has these problems:\n${last.problems
        .map((problem) => `- ${problem}`)
        .join("\n")}\n\nReply with the corrected JSON object, in the same form.`;
    }
  }

  if (!last.workflow) {
    throw new Error(`The model didn't return a workflow this app can open: ${last.problems.join(" ")}`);
  }

  return {
    ...generated(
      {
        ...last,
        workflow: last.workflow,
      },
      request,
    ),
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
  const kinds = [...new Set(workflow.nodes.map((node) => node.data.kind))];

  if (MOCK_CLAUDE) {
    const steps = workflow.nodes.filter((node) => node.data.kind !== "trigger").map((node) => node.data.label);
    const text = `Mock: this workflow runs ${steps.join(", then ") || "nothing yet"}.`;

    onText(text);
    return { text, meta: { mock: true } };
  }

  const system = [
    "You explain automation workflows to the person who uses them, in plain language: two to four sentences on what the workflow does, what it starts from and what it produces, and anything it sends or changes. No lists, no headings, no node ids.",
    "",
    "The node kinds it uses:",
    ...kinds.map((kind) => `- ${kind}: ${NODE_GUIDE[kind]}`),
  ].join("\n");

  const prompt = `<workflow>\n${JSON.stringify(forModel(workflow))}\n</workflow>`;
  const answer = await ask({
    request: { description: "explain", ...options },
    prompt,
    system,
    signal,
    onText,
  });

  return { text: answer.text.trim(), meta: answer.meta };
}

/**
 * Checks a workflow an MCP client's model wrote, lays it out and saves it as a new workflow, switched
 * off: no webhook, schedule, message trigger or MCP offer. A reply in the generator's form ({ workflow, … }) works too.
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
  if (!workflow || problems.length) {
    return { ok: false, problems };
  }

  const { schedule: _s, messages: _t, mcp: _m, webhook: _w, ...rest } = workflow;
  const id = `wf-${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  const saved = await save({
    ...rest,
    id,
    nodes: layOut(workflow),
  });

  return { ok: true, workflow: saved };
}
