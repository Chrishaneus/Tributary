import { toolCallRecord, type ToolCallRecord } from "#lib/common/types.ts";
import { callTool, listTools, type McpTool } from "#lib/server/mcp/client.ts";
import type { NetPolicy } from "#lib/server/security/network-guard.ts";

const ONE_PLACEHOLDER = /^\{\{\s*[\w.-]+\s*\}\}$/;

/** The JSON type a tool's input schema gives a property, if it gives one. */
function propertyType(schema: McpTool["inputSchema"] | undefined, key: string): string | undefined {
  const type = (schema?.properties?.[key] as { type?: unknown } | undefined)?.type;
  return typeof type === "string" ? type : undefined;
}

/**
 * The tool's arguments: the node's JSON with placeholders filled in every text value. A value that is
 * one placeholder on its own, such as "{{input}}", becomes a number, true/false, a list or an object
 * when the tool expects one and the text parses as JSON; otherwise it stays text.
 */
export function fillArguments(
  template: string,
  render: (text: string) => string,
  schema?: McpTool["inputSchema"],
): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(template.trim() || "{}");
  } catch (err) {
    throw new Error(`The arguments aren't valid JSON: ${(err as Error).message}`, { cause: err });
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("The arguments must be a JSON object, such as {}.");
  }
  const fill = (value: unknown, type?: string): unknown => {
    if (typeof value === "string") {
      const text = render(value);
      if (ONE_PLACEHOLDER.test(value.trim()) && type && type !== "string") {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }
      return text;
    }
    if (Array.isArray(value)) return value.map((v) => fill(v));
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fill(v)]));
    }
    return value;
  };
  return Object.fromEntries(
    Object.entries(parsed as Record<string, unknown>).map(([key, value]) => [
      key,
      fill(value, propertyType(schema, key)),
    ]),
  );
}

/** Runs an MCP tool node: fills in the arguments and calls the tool. */
export async function runMcpTool(
  config: { server: string; tool: string; arguments: string; timeoutSeconds: number },
  render: (text: string) => string,
  signal: AbortSignal,
  policy: NetPolicy,
  onToolCall?: (call: ToolCallRecord) => void,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  if (!config.server.trim()) throw new Error("Pick an MCP server.");
  if (!config.tool.trim()) throw new Error("Pick a tool.");
  const tools = await listTools(config.server, policy);
  const tool = tools.find((t) => t.name === config.tool);
  if (!tool) throw new Error(`The MCP server "${config.server}" has no tool called "${config.tool}".`);
  const args = fillArguments(config.arguments, render, tool.inputSchema);
  const name = `${config.server} › ${config.tool}`;
  let text: string;
  try {
    text = await callTool(config.server, config.tool, args, {
      signal,
      policy,
      ...(config.timeoutSeconds > 0 ? { timeoutMs: config.timeoutSeconds * 1000 } : {}),
    });
  } catch (err) {
    if (!signal.aborted) onToolCall?.(toolCallRecord(name, false, args, (err as Error).message));
    throw err;
  }
  const call = toolCallRecord(name, true, args, text);
  onToolCall?.(call);
  return { text, meta: { server: config.server, tool: config.tool, toolCalls: [call] } };
}
