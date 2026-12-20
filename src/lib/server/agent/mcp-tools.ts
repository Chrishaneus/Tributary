import type Anthropic from "@anthropic-ai/sdk";
import type { AgentTool } from "#lib/server/agent/tools.ts";
import { callTool, listTools } from "#lib/server/mcp/client.ts";
import type { NetPolicy } from "#lib/server/security/network-guard.ts";

/** Claude's tool names: letters, digits, _ and -, at most 64 characters. */
const toolName = (server: string, tool: string) => `${server}__${tool}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/**
 * The tools of the given MCP servers, as Agent tools named `<server>__<tool>`. Calls go to the server
 * through this app, so local servers work with both the Claude API and the Claude login.
 */
export async function mcpAgentTools(
  servers: string[],
  policy: NetPolicy,
  clip: (text: string) => string,
): Promise<AgentTool[]> {
  const result: AgentTool[] = [];
  const taken = new Set<string>();
  for (const server of servers) {
    for (const tool of await listTools(server, policy)) {
      let name = toolName(server, tool.name);
      for (let n = 2; taken.has(name); n++) name = `${toolName(server, tool.name).slice(0, 60)}_${n}`;
      taken.add(name);
      result.push({
        definition: {
          name,
          description: `From the MCP server "${server}". ${tool.description ?? ""}`.trim(),
          input_schema: { ...tool.inputSchema, type: "object" } as Anthropic.Beta.BetaTool["input_schema"],
          eager_input_streaming: true,
        },
        // The server checks the input against its own schema.
        check: (input) =>
          typeof input === "object" && input !== null && !Array.isArray(input)
            ? { ok: true, value: input as Record<string, unknown> }
            : { ok: false, error: "The input must be a JSON object." },
        run: async (input, ctx) =>
          clip(await callTool(server, tool.name, input, { signal: ctx.signal, policy: ctx.policy })),
      });
    }
  }
  return result;
}
