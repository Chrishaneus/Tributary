// A small MCP server over stdio for the tests: echo, add (structured output) and fail.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({ name: "test-server", version: "1.0.0" });

server.registerTool(
  "echo",
  { description: "Repeats the text it's given.", inputSchema: { text: z.string().describe("Text to repeat") } },
  async ({ text }) => ({ content: [{ type: "text", text: `echo: ${text}` }] }),
);

server.registerTool(
  "add",
  {
    description: "Adds two numbers.",
    inputSchema: { a: z.number(), b: z.number() },
    outputSchema: { sum: z.number() },
  },
  async ({ a, b }) => ({ content: [{ type: "text", text: String(a + b) }], structuredContent: { sum: a + b } }),
);

server.registerTool("fail", { description: "Always fails." }, async () => ({
  content: [{ type: "text", text: "This tool always fails." }],
  isError: true,
}));

// Shows that env values from the servers file reach the server.
server.registerTool("env", { description: "Returns the TEST_VALUE environment variable." }, async () => ({
  content: [{ type: "text", text: process.env.TEST_VALUE ?? "(unset)" }],
}));

await server.connect(new StdioServerTransport());
