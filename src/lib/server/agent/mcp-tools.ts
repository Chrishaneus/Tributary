import type Anthropic from "@anthropic-ai/sdk";
import type { AgentTool, ToolContext } from "#lib/server/agent/types.ts";
import { callTool, listResources, listTools, readResource } from "#lib/server/mcp/client.ts";
import type { McpResource } from "#lib/server/mcp/types.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";

/** Claude's tool names: letters, digits, _ and -, at most 64 characters. */
const toolName = (
  server: string,
  tool: string,
) => `${server}__${tool}`.replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 64);

/** Waits for a person to approve a call to a server marked "ask first"; a rejection throws. */
async function approve({
  server,
  tool,
  input,
  context,
}: {
  server: string;
  tool: string;
  input: Record<string, unknown>;
  context: ToolContext;
}) {
  if (!context.askApproval) {
    throw new Error(`Calls to the MCP server "${server}" need approval, which isn't available here.`);
  }

  const decision = await context.askApproval(
    `Claude wants to call the tool "${tool}" of the MCP server "${server}" with:\n\n${JSON.stringify(input, null, 2)}`,
  );
  if (!decision.approved) {
    throw new Error(
      `A person rejected this call${decision.note ? `: ${decision.note.replace(/[.!?]?$/, ".")}` : "."} Don't try it again.`,
    );
  }
}

/**
 * The tools of the given MCP servers, as Agent tools named `<server>__<tool>`, and for servers with
 * resources a `<server>__read_resource` tool. Calls go to the server
 * through this app, so local servers work with both the Claude API and the Claude login.
 */
export async function mcpAgentTools(
  servers: string[],
  policy: NetworkPolicy,
  clip: (text: string) => string,
): Promise<AgentTool[]> {
  const result: AgentTool[] = [];
  const taken = new Set<string>();
  for (const server of servers) {
    for (const tool of await listTools(server, policy)) {
      let name = toolName(server, tool.name);
      for (let suffix = 2; taken.has(name); suffix++) {
        name = `${toolName(server, tool.name).slice(0, 60)}_${suffix}`;
      }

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
        run: async (
          input,
          context,
        ) => {
          if (context.config.mcpAsk.includes(server)) {
            await approve({
              server,
              tool: tool.name,
              input,
              context,
            });
          }

          return clip(
            await callTool({
              server,
              tool: tool.name,
              args: input,
              signal: context.signal,
              policy: context.policy,
            }),
          );
        },
      });
    }

    const resources = await listResources(server, policy);
    if (resources.length) {
      let name = toolName(server, "read_resource");
      for (let suffix = 2; taken.has(name); suffix++) {
        name = `${toolName(server, "read_resource").slice(0, 60)}_${suffix}`;
      }

      taken.add(name);
      result.push(
        readResourceTool({
          name,
          server,
          resources,
          clip,
        }),
      );
    }
  }

  return result;
}

/** How many of a server's resources the read tool's description names. */
const LISTED_RESOURCES = 25;

/** A tool that reads one of a server's resources by URI; its description lists what the server offers. */
function readResourceTool({
  name,
  server,
  resources,
  clip,
}: {
  name: string;
  server: string;
  resources: McpResource[];
  clip: (text: string) => string;
}): AgentTool {
  const listed = resources
    .slice(0, LISTED_RESOURCES)
    .map((resource) => {
      const about = [resource.title ?? resource.name, resource.description].filter(Boolean).join(": ");
      return `- ${resource.uri}${resource.template ? " (a template: fill in the parts in braces)" : ""}${about ? ` (${about})` : ""}`;
    })
    .join("\n");

  const more = resources.length > LISTED_RESOURCES ? `\n…and ${resources.length - LISTED_RESOURCES} more.` : "";

  return {
    definition: {
      name,
      description: `Reads a resource of the MCP server "${server}" by its URI and returns its text. It offers:\n${listed}${more}`,
      input_schema: {
        type: "object",
        properties: { uri: { type: "string", description: "The resource's URI." } },
        required: ["uri"],
      },
      eager_input_streaming: true,
    },
    check: (input) =>
      typeof input === "object" && input !== null && typeof (input as { uri?: unknown }).uri === "string"
        ? { ok: true, value: input as Record<string, unknown> }
        : { ok: false, error: '"uri" is required.' },
    run: async (
      input,
      context,
    ) =>
      clip(
        await readResource(server, String(input.uri), {
          signal: context.signal,
          policy: context.policy,
        }),
      ),
  };
}
