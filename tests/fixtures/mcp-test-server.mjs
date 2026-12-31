// A small MCP server over stdio for the tests: tools (echo, add with structured output, fail, env), a
// resource and a resource template, and a prompt.
import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

const server = new McpServer({
  name: "test-server",
  version: "1.0.0",
});

server.registerTool(
  "echo",
  {
    description: "Repeats the text it's given.",
    inputSchema: { text: z.string().describe("Text to repeat") },
  },
  async ({ text }) => ({ content: [{ type: "text", text: `echo: ${text}` }] }),
);

server.registerTool(
  "add",
  {
    description: "Adds two numbers.",
    inputSchema: { a: z.number(), b: z.number() },
    outputSchema: { sum: z.number() },
  },
  async ({ a: first, b: second }) => ({
    content: [{ type: "text", text: String(first + second) }],
    structuredContent: { sum: first + second },
  }),
);

server.registerTool("fail", { description: "Always fails." }, async () => ({
  content: [{ type: "text", text: "This tool always fails." }],
  isError: true,
}));

// Shows that env values from the servers file reach the server.
server.registerTool("env", { description: "Returns the TEST_VALUE environment variable." }, async () => ({
  content: [{ type: "text", text: process.env.TEST_VALUE ?? "(unset)" }],
}));

server.registerResource(
  "note",
  "test://note",
  {
    title: "A note",
    description: "A short note.",
    mimeType: "text/plain",
  },
  async (uri) => ({ contents: [{ uri: uri.href, text: "A note from the test server." }] }),
);

server.registerResource(
  "greeting",
  new ResourceTemplate("test://greeting/{name}", { list: undefined }),
  { description: "A greeting for someone." },
  async (uri, { name }) => ({ contents: [{ uri: uri.href, text: `Hello, ${name}!` }] }),
);

server.registerPrompt(
  "review",
  {
    description: "Asks for a review of some text.",
    argsSchema: { text: z.string().describe("What to review") },
  },
  ({ text }) => ({ messages: [{ role: "user", content: { type: "text", text: `Please review this:\n\n${text}` } }] }),
);

await server.connect(new StdioServerTransport());
