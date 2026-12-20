// The app as an MCP server: saved workflows that are switched on become tools MCP clients (Claude Code,
// Claude Desktop…) can call. Each tool takes the run input and returns the run's results. This is
// MCP's streamable HTTP transport without sessions or server-sent events: every request gets one JSON
// answer, which the protocol allows.
import { mcpToolName } from "#lib/common/mcp.ts";
import type { Workflow } from "#lib/common/types.ts";
import type { RunSummary } from "#lib/server/engine/run-workflow.ts";

/** Protocol versions this server speaks, newest first. */
export const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

export interface McpServerDeps {
  listWorkflows: () => Promise<Workflow[]>;
  run: (workflow: Workflow, input: string, signal: AbortSignal) => Promise<RunSummary>;
}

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

/** The offered workflows with their tool names, unique and stable (by workflow name, then id). */
export function workflowTools(workflows: Workflow[]): { name: string; workflow: Workflow }[] {
  const offered = workflows
    .filter((w) => w.mcp?.enabled)
    .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const taken = new Set<string>();
  return offered.map((workflow) => {
    const base = mcpToolName(workflow.name);
    let name = base;
    for (let n = 2; taken.has(name); n++) name = `${base.slice(0, 60)}_${n}`;
    taken.add(name);
    return { name, workflow };
  });
}

/** The text an MCP client gets back: the one result alone, or all of them labelled. */
export function resultText(summary: RunSummary): string {
  const entries = Object.entries(summary.results);
  if (!summary.ok) return `The workflow failed: ${summary.error ?? "unknown error"}`;
  if (entries.length === 0) return "The workflow finished without results.";
  if (entries.length === 1) return entries[0][1];
  return entries.map(([label, value]) => `## ${label}\n\n${value}`).join("\n\n");
}

const result = (id: JsonRpcId, value: unknown) => ({ jsonrpc: "2.0" as const, id, result: value });
const failure = (id: JsonRpcId | null, code: number, message: string) => ({
  jsonrpc: "2.0" as const,
  id,
  error: { code, message },
});

/**
 * Answers one JSON-RPC message. Notifications (no id) get no answer: the caller replies 202 with no
 * body.
 */
export async function handleMcpMessage(
  message: unknown,
  deps: McpServerDeps,
  signal: AbortSignal,
): Promise<object | null> {
  if (typeof message !== "object" || message === null || Array.isArray(message)) {
    return failure(null, INVALID_REQUEST, "Send one JSON-RPC request per POST.");
  }
  const request = message as JsonRpcRequest;
  if (request.jsonrpc !== "2.0" || typeof request.method !== "string") {
    return failure(request.id ?? null, INVALID_REQUEST, "Not a JSON-RPC 2.0 request.");
  }
  if (request.id === undefined) return null;
  const id = request.id;
  const params = request.params ?? {};

  switch (request.method) {
    case "initialize": {
      const asked = String(params.protocolVersion ?? "");
      return result(id, {
        protocolVersion: PROTOCOL_VERSIONS.includes(asked) ? asked : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "tributary", title: "Tributary", version: "1.0.0" },
        instructions: "Each tool runs one saved Tributary workflow with the given input and returns its results.",
      });
    }
    case "ping":
      return result(id, {});
    case "tools/list": {
      const tools = workflowTools(await deps.listWorkflows()).map(({ name, workflow }) => ({
        name,
        title: workflow.name,
        description: workflow.description.trim() || `Runs the workflow "${workflow.name}".`,
        inputSchema: {
          type: "object",
          properties: { input: { type: "string", description: "The run input: the text the workflow starts with." } },
        },
      }));
      return result(id, { tools });
    }
    case "tools/call": {
      const name = params.name;
      const args = (params.arguments ?? {}) as Record<string, unknown>;
      if (typeof name !== "string") return failure(id, INVALID_PARAMS, "params.name must be a tool name.");
      const tool = workflowTools(await deps.listWorkflows()).find((t) => t.name === name);
      if (!tool) return failure(id, INVALID_PARAMS, `There's no tool called "${name}".`);
      if (args.input !== undefined && typeof args.input !== "string") {
        return result(id, { content: [{ type: "text", text: '"input" must be text.' }], isError: true });
      }
      const summary = await deps.run(tool.workflow, (args.input as string | undefined) ?? "", signal);
      return result(id, {
        content: [{ type: "text", text: resultText(summary) }],
        isError: !summary.ok,
      });
    }
    default:
      return failure(id, METHOD_NOT_FOUND, `This server doesn't support "${request.method}".`);
  }
}
