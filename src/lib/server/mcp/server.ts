// The app as an MCP server: saved workflows that are switched on become tools MCP clients (Claude Code,
// Claude Desktop…) can call. Each tool takes the run input and returns the run's results. Each offered
// workflow is also a resource (what it does and how its last run went) and a prompt that asks the model
// to run it. This is
// MCP's streamable HTTP transport without sessions or server-sent events: every request gets one JSON
// answer, which the protocol allows.
import { mcpToolName } from "#lib/common/mcp.ts";
import type { RunRecord, Workflow } from "#lib/common/types.ts";
import type { RunSummary } from "#lib/server/engine/run-workflow.ts";

/** Protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface McpServerDependencies {
  listWorkflows: () => Promise<Workflow[]>;
  run: (workflow: Workflow, input: string, signal: AbortSignal) => Promise<RunSummary>;
  /** The workflow's newest run in history, if any. */
  lastRun: (workflowId: string) => Promise<RunRecord | null>;
  /**
   * Building workflows: the format's instructions, and checking and saving a workflow an MCP client's
   * model wrote. Without them, the server offers only the saved workflows.
   */
  builder?: {
    format: () => string;
    create: (raw: unknown) => Promise<
      | {
          ok: true;
          workflow: Workflow;
        }
      | {
          ok: false;
          problems: string[];
        }
    >;
  };
}

/** Tools that build workflows, named so no workflow's tool can take their names. */
export const FORMAT_TOOL = "get_workflow_format";
export const CREATE_TOOL = "create_workflow";

const BUILDER_TOOLS = [
  {
    name: FORMAT_TOOL,
    title: "How to write a Tributary workflow",
    description:
      "Returns the instructions for writing a Tributary workflow as JSON: its shape, the rules, every node kind with its settings, and examples. Read them before calling create_workflow.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: CREATE_TOOL,
    title: "Create a Tributary workflow",
    description:
      "Checks a workflow written in the format get_workflow_format describes, and saves it in Tributary for the person to review and run. It is never switched on for webhooks, schedules or MCP. If it has problems, they're returned to fix; call again with the fixed workflow.",
    inputSchema: {
      type: "object",
      properties: { workflow: { type: "object", description: "The workflow: { name, description, nodes, edges }." } },
      required: ["workflow"],
    },
  },
];

type JsonRpcId = string | number;

interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
}

/** Errors defined by JSON-RPC. */
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
/** MCP's error for a resource URI the server doesn't know. */
const RESOURCE_NOT_FOUND = -32002;

const RESOURCE_PREFIX = "tributary://workflows/";

/** The offered workflows with their tool names, unique and stable (by workflow name, then id). */
export function workflowTools(workflows: Workflow[]): {
  name: string;
  workflow: Workflow;
}[] {
  const offered = workflows
    .filter((workflow) => workflow.mcp?.enabled)
    .sort((first, second) => first.name.localeCompare(second.name) || first.id.localeCompare(second.id));
  const taken = new Set<string>([FORMAT_TOOL, CREATE_TOOL]);

  return offered.map((workflow) => {
    const base = mcpToolName(workflow.name);
    let name = base;
    for (let suffix = 2; taken.has(name); suffix++) {
      name = `${base.slice(0, 60)}_${suffix}`;
    }

    taken.add(name);
    return { name, workflow };
  });
}

/** The text an MCP client gets back: the one result alone, or all of them labelled. */
export function resultText(summary: RunSummary): string {
  const entries = Object.entries(summary.results);
  if (!summary.ok) {
    return `The workflow failed: ${summary.error ?? "unknown error"}`;
  }

  if (entries.length === 0) {
    return "The workflow finished without results.";
  }

  if (entries.length === 1) {
    return entries[0][1];
  }

  return entries.map(([label, value]) => `## ${label}\n\n${value}`).join("\n\n");
}

/** How a run ended, from its record's `ok`; a run that was cut short has none. */
function outcome(ok: boolean | undefined): string {
  if (ok === undefined) {
    return "Didn't finish";
  }

  return ok ? "Finished" : "Failed";
}

/** An offered workflow as a resource: what it does, how to run it, and how its last run went. */
export function workflowResourceText(
  tool: string,
  workflow: Workflow,
  last: RunRecord | null,
): string {
  const lines = [
    `# ${workflow.name}`,
    "",
    workflow.description.trim() || "No description.",
    "",
    `Run it with the tool \`${tool}\`, whose \`input\` is the text the workflow starts with.`,
    "",
    "## Last run",
    "",
  ];

  if (!last) {
    return [...lines, "It hasn't run yet."].join("\n");
  }

  const when = last.finishedAt ?? last.startedAt;

  lines.push(`${outcome(last.ok)} at ${when} (started from ${last.trigger}).`);
  if (last.input) {
    lines.push("", "Input:", "", last.input);
  }

  if (last.error) {
    lines.push("", `Error: ${last.error}`);
  }

  for (const [label, value] of Object.entries(last.outputs)) {
    lines.push("", `### ${label}`, "", value);
  }

  return lines.join("\n");
}

const result = (
  id: JsonRpcId,
  value: unknown,
) => ({ jsonrpc: "2.0" as const, id, result: value });
const failure = (
  id: JsonRpcId | null,
  code: number,
  message: string,
) => ({
  jsonrpc: "2.0" as const,
  id,
  error: { code, message },
});

type Params = Record<string, unknown>;

/** A tool's answer as MCP wants it. */
const textContent = (
  text: string,
  isError?: boolean,
) => ({
  content: [{ type: "text", text }],
  ...(isError === undefined ? {} : { isError }),
});

const offeredTools = async (dependencies: McpServerDependencies) => workflowTools(await dependencies.listWorkflows());

const runsWorkflow = (workflow: Workflow) => workflow.description.trim() || `Runs the workflow "${workflow.name}".`;

function initialize(
  id: JsonRpcId,
  params: Params,
  dependencies: McpServerDependencies,
) {
  const asked = String(params.protocolVersion ?? "");
  return result(id, {
    protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
    capabilities: {
      tools: { listChanged: false },
      resources: { listChanged: false },
      prompts: { listChanged: false },
    },
    serverInfo: { name: "tributary", title: "Tributary", version: "1.0.0" },
    instructions: `Each workflow tool runs one saved Tributary workflow with the given input and returns its results. Each workflow's resource says what it does and how its last run went.${
      dependencies.builder
        ? ` To build a new workflow for the person, read ${FORMAT_TOOL}, then call ${CREATE_TOOL}; they review and run it in Tributary.`
        : ""
    }`,
  });
}

async function listTools(
  id: JsonRpcId,
  dependencies: McpServerDependencies,
) {
  const tools = (await offeredTools(dependencies)).map(({ name, workflow }) => ({
    name,
    title: workflow.name,
    description: runsWorkflow(workflow),
    inputSchema: {
      type: "object",
      properties: { input: { type: "string", description: "The run input: the text the workflow starts with." } },
    },
  }));
  return result(id, { tools: [...(dependencies.builder ? BUILDER_TOOLS : []), ...tools] });
}

/** Checks and saves a workflow the client's model wrote, and says how that went. */
async function createWorkflow(
  builder: NonNullable<McpServerDependencies["builder"]>,
  raw: unknown,
) {
  const created = await builder.create(raw);
  if (!created.ok) {
    const problems = created.problems.map((problem) => `- ${problem}`).join("\n");
    return textContent(
      `The workflow wasn't saved. Fix these problems and call ${CREATE_TOOL} again:\n${problems}`,
      true,
    );
  }

  const { name, id } = created.workflow;

  return textContent(
    `Saved the workflow "${name}" (${id}) in Tributary. The person can open it from the sidebar's saved workflows, review it and run it; it isn't switched on for webhooks, schedules or MCP.`,
    false,
  );
}

async function callTool({
  id,
  params,
  dependencies,
  signal,
}: {
  id: JsonRpcId;
  params: Params;
  dependencies: McpServerDependencies;
  signal: AbortSignal;
}) {
  const name = params.name;
  const args = (params.arguments ?? {}) as Record<string, unknown>;
  if (typeof name !== "string") {
    return failure(id, INVALID_PARAMS, "params.name must be a tool name.");
  }

  if (dependencies.builder && name === FORMAT_TOOL) {
    return result(id, textContent(dependencies.builder.format()));
  }

  if (dependencies.builder && name === CREATE_TOOL) {
    return result(id, await createWorkflow(dependencies.builder, args.workflow));
  }

  const tool = (await offeredTools(dependencies)).find((tool) => tool.name === name);
  if (!tool) {
    return failure(id, INVALID_PARAMS, `There's no tool called "${name}".`);
  }

  if (args.input !== undefined && typeof args.input !== "string") {
    return result(id, textContent('"input" must be text.', true));
  }

  const summary = await dependencies.run(tool.workflow, (args.input as string | undefined) ?? "", signal);

  return result(id, textContent(resultText(summary), !summary.ok));
}

async function listResources(
  id: JsonRpcId,
  dependencies: McpServerDependencies,
) {
  const resources = (await offeredTools(dependencies)).map(({ name, workflow }) => ({
    uri: RESOURCE_PREFIX + name,
    name,
    title: workflow.name,
    description: workflow.description.trim() || `The workflow "${workflow.name}" and its last run.`,
    mimeType: "text/markdown",
  }));
  return result(id, { resources });
}

async function readResource(
  id: JsonRpcId,
  params: Params,
  dependencies: McpServerDependencies,
) {
  const uri = params.uri;
  if (typeof uri !== "string") {
    return failure(id, INVALID_PARAMS, "params.uri must be a resource URI.");
  }

  const tool = (await offeredTools(dependencies)).find((tool) => RESOURCE_PREFIX + tool.name === uri);
  if (!tool) {
    return failure(id, RESOURCE_NOT_FOUND, `There's no resource "${uri}".`);
  }

  const text = workflowResourceText(tool.name, tool.workflow, await dependencies.lastRun(tool.workflow.id));

  return result(id, { contents: [{ uri, mimeType: "text/markdown", text }] });
}

async function listPrompts(
  id: JsonRpcId,
  dependencies: McpServerDependencies,
) {
  const prompts = (await offeredTools(dependencies)).map(({ name, workflow }) => ({
    name,
    title: workflow.name,
    description: runsWorkflow(workflow),
    arguments: [{ name: "input", description: "The text the workflow starts with.", required: false }],
  }));
  return result(id, { prompts });
}

async function getPrompt(
  id: JsonRpcId,
  params: Params,
  dependencies: McpServerDependencies,
) {
  const name = params.name;
  if (typeof name !== "string") {
    return failure(id, INVALID_PARAMS, "params.name must be a prompt name.");
  }

  const tool = (await offeredTools(dependencies)).find((tool) => tool.name === name);
  if (!tool) {
    return failure(id, INVALID_PARAMS, `There's no prompt called "${name}".`);
  }

  const input = (params.arguments as Record<string, unknown> | undefined)?.input;
  const text =
    `Run the Tributary workflow "${tool.workflow.name}" with the tool \`${tool.name}\`` +
    (typeof input === "string" && input.trim() ? ` and this input:\n\n${input}\n\n` : ". ") +
    "Then show me its result.";

  return result(id, {
    description: tool.workflow.description.trim() || undefined,
    messages: [{ role: "user", content: { type: "text", text } }],
  });
}

/**
 * Answers one JSON-RPC message. Notifications (no id) get no answer: the caller replies 202 with no
 * body.
 */
export async function handleMcpMessage(
  message: unknown,
  dependencies: McpServerDependencies,
  signal: AbortSignal,
): Promise<object | null> {
  if (
    typeof message !== "object" ||
    message === null ||
    Array.isArray(message)
  ) {
    return failure(null, INVALID_REQUEST, "Send one JSON-RPC request per POST.");
  }

  const request = message as JsonRpcRequest;
  if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return failure(request.id ?? null, INVALID_REQUEST, "Not a JSON-RPC 2.0 request.");
  }

  if (request.id === undefined) {
    return null;
  }

  const id = request.id;
  const params = request.params ?? {};

  switch (request.method) {
    case "initialize":
      return initialize(id, params, dependencies);
    case "ping":
      return result(id, {});
    case "tools/list":
      return listTools(id, dependencies);
    case "tools/call":
      return callTool({
        id,
        params,
        dependencies,
        signal,
      });
    case "resources/list":
      return listResources(id, dependencies);
    case "resources/templates/list":
      return result(id, { resourceTemplates: [] });
    case "resources/read":
      return readResource(id, params, dependencies);
    case "prompts/list":
      return listPrompts(id, dependencies);
    case "prompts/get":
      return getPrompt(id, params, dependencies);
    default:
      return failure(id, METHOD_NOT_FOUND, `This server doesn't support "${request.method}".`);
  }
}
