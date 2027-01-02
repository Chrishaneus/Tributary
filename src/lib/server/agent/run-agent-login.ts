import type { TextResult } from "#lib/server/engine/types.ts";
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import type Anthropic from "@anthropic-ai/sdk";
import type { AgentConfig, ToolCallRecord } from "#lib/common/types";
import { toolCallRecord } from "#lib/common/runs/run-records.ts";
import type {
  AgentCallbacks,
  AgentTool,
  ToolContext,
} from "#lib/server/agent/types.ts";
import { runToolCall } from "#lib/server/agent/tools.ts";
import { allowOnly, runClaudeCode } from "#lib/server/claude/claude-code.ts";

/** The in-process MCP server that hands the node's tools to Claude Code; its tools are named mcp__workflow__…. */
const SERVER = "workflow";
const PREFIX = `mcp__${SERVER}__`;

/**
 * The tool's JSON Schema as the zod shape the SDK's `tool()` takes. Schemas zod can't convert (some MCP
 * servers use rarer JSON Schema features) fall back to accepting any value for each property; the tool
 * checks its input itself.
 */
function shapeOf(schema: Anthropic.Beta.BetaTool["input_schema"]) {
  try {
    return (z.fromJSONSchema(schema as Parameters<typeof z.fromJSONSchema>[0]) as z.ZodObject).shape;
  } catch {
    const required = new Set(schema.required ?? []);
    return Object.fromEntries(
      Object.keys(schema.properties ?? {}).map((key) => [key, required.has(key) ? z.any() : z.any().optional()]),
    );
  }
}

/**
 * Runs an Agent node through Claude Code and the Claude login on this machine. The node's tools still
 * run in this app, under its network rules and secrets; Claude Code's own tools stay off, apart from
 * the web tools the node switches on.
 */
export async function runAgentWithClaudeLogin({
  config,
  task,
  system,
  tools,
  context,
  callbacks,
  describeCall,
}: {
  config: AgentConfig;
  task: string;
  system: string;
  tools: AgentTool[];
  context: ToolContext;
  callbacks: AgentCallbacks;
  describeCall: (name: string, input: Record<string, unknown>) => string;
}): Promise<TextResult> {
  const toolCalls: ToolCallRecord[] = [];
  const server = createSdkMcpServer({
    name: SERVER,
    tools: tools.map((agentTool) =>
      tool(
        agentTool.definition.name,
        agentTool.definition.description ?? "",
        shapeOf(agentTool.definition.input_schema),
        async (args) => {
          const call = {
            type: "tool_use",
            id: "",
            name: agentTool.definition.name,
            input: args,
            caller: { type: "direct" },
          };
          const { result, ok } = await runToolCall(tools, call as Anthropic.Beta.BetaToolUseBlock, context);
          const text = String(result.content);
          const record = toolCallRecord({
            name: agentTool.definition.name,
            ok,
            input: args,
            result: text,
          });

          toolCalls.push(record);
          callbacks.onToolCall?.(record);

          return { content: [{ type: "text" as const, text }], isError: !ok };
        },
      ),
    ),
  });

  const web = [...(config.webSearch ? ["WebSearch"] : []), ...(config.webFetch ? ["WebFetch"] : [])];

  const { text, meta } = await runClaudeCode({
    prompt: task,
    system,
    model: config.model,
    effort: config.effort,
    maxTokens: config.maxTokens,
    maxTurns: config.maxTurns,
    builtinTools: web,
    ...(tools.length ? { mcpServers: { [SERVER]: server } } : {}),
    canUseTool: allowOnly([...web, ...tools.map((tool) => PREFIX + tool.definition.name)], context.policy),
    signal: context.signal,
    lastReplyOnly: true,
    onText: callbacks.onText,
    onToolUse: (
      name,
      input,
    ) => callbacks.onProgress(describeCall(name.replace(PREFIX, ""), input)),
  });

  return { text, meta: { ...meta, toolCalls } };
}
