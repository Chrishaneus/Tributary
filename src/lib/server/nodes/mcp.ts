import type { TextResult } from "#lib/server/engine/types.ts";
import type { McpConfig, ToolCallRecord } from "#lib/common/types.ts";
import { toolCallRecord } from "#lib/common/run-records.ts";
import { callTool, getPrompt, listTools, readResource } from "#lib/server/mcp/client.ts";
import type { McpTool } from "#lib/server/mcp/types.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";

const ONE_PLACEHOLDER = /^\{\{\s*[\w.-]+\s*\}\}$/;

/** The JSON type a tool's input schema gives a property, if it gives one. */
function propertyType(
  schema: McpTool["inputSchema"] | undefined,
  key: string,
): string | undefined {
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
  } catch (error) {
    throw new Error(`The arguments aren't valid JSON: ${(error as Error).message}`, { cause: error });
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    Array.isArray(parsed)
  ) {
    throw new Error("The arguments must be a JSON object, such as {}.");
  }

  const fill = (
    value: unknown,
    type?: string,
  ): unknown => {
    if (typeof value === "string") {
      const text = render(value);
      if (
        ONE_PLACEHOLDER.test(value.trim()) &&
        type &&
        type !== "string"
      ) {
        try {
          return JSON.parse(text);
        } catch {
          return text;
        }
      }

      return text;
    }

    if (Array.isArray(value)) {
      return value.map((item) => fill(item));
    }

    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(Object.entries(value).map(([key, value]) => [key, fill(value)]));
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

/** Runs an MCP tool node: calls a tool, reads a resource or gets a prompt, with placeholders filled in. */
export async function runMcpTool({
  config,
  render,
  signal,
  policy,
  onToolCall,
}: {
  config: McpConfig;
  render: (text: string) => string;
  signal: AbortSignal;
  policy: NetworkPolicy;
  onToolCall?: (call: ToolCallRecord) => void;
}): Promise<TextResult> {
  if (!config.server.trim()) {
    throw new Error("Pick an MCP server.");
  }

  const options = {
    signal,
    policy,
    ...(config.timeoutSeconds > 0 ? { timeoutMs: config.timeoutSeconds * 1000 } : {}),
  };
  const { name, input, call } = await prepare({
    config,
    render,
    policy,
    options,
  });

  let text: string;
  try {
    text = await call();
  } catch (error) {
    if (!signal.aborted) {
      onToolCall?.(
        toolCallRecord({
          name,
          ok: false,
          input,
          result: (error as Error).message,
        }),
      );
    }

    throw error;
  }

  const record = toolCallRecord({
    name,
    ok: true,
    input,
    result: text,
  });

  onToolCall?.(record);

  const what = {
    resource: { uri: input.uri },
    prompt: { prompt: config.prompt },
    tool: { tool: config.tool },
  }[config.action];

  return { text, meta: { server: config.server, action: config.action, ...what, toolCalls: [record] } };
}

/** What the node will ask the server, for the record, and the call that asks it. */
async function prepare({
  config,
  render,
  policy,
  options,
}: {
  config: McpConfig;
  render: (text: string) => string;
  policy: NetworkPolicy;
  options: {
    signal: AbortSignal;
    policy: NetworkPolicy;
    timeoutMs?: number;
  };
}): Promise<{
  name: string;
  input: Record<string, unknown>;
  call: () => Promise<string>;
}> {
  const { server } = config;
  if (config.action === "resource") {
    const uri = render(config.uri).trim();
    if (!uri) {
      throw new Error("The resource URI is empty.");
    }

    return { name: `${server} › read resource`, input: { uri }, call: () => readResource(server, uri, options) };
  }

  if (config.action === "prompt") {
    if (!config.prompt.trim()) {
      throw new Error("Pick a prompt.");
    }

    // Prompt arguments are text.
    const args = Object.fromEntries(
      Object.entries(fillArguments(config.arguments, render)).map(([name, value]) => [
        name,
        typeof value === "string" ? value : JSON.stringify(value),
      ]),
    );

    return {
      name: `${server} › prompt ${config.prompt}`,
      input: args,
      call: () =>
        getPrompt({
          server,
          prompt: config.prompt,
          args,
          ...options,
        }),
    };
  }

  if (!config.tool.trim()) {
    throw new Error("Pick a tool.");
  }

  const tools = await listTools(server, policy);
  const tool = tools.find((tool) => tool.name === config.tool);
  if (!tool) {
    throw new Error(`The MCP server "${server}" has no tool called "${config.tool}".`);
  }

  const args = fillArguments(config.arguments, render, tool.inputSchema);

  return {
    name: `${server} › ${config.tool}`,
    input: args,
    call: () =>
      callTool({
        server,
        tool: config.tool,
        args,
        ...options,
      }),
  };
}
