import {
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { expect, test } from "@playwright/test";

// Trigger → Template ("Hello, {{input}}!") → Output, offered to MCP clients.
const workflow = {
  id: "greet",
  name: "Greet",
  description: "Greets someone.",
  mcp: { enabled: true },
  nodes: [
    { id: "t", type: "workflow", position: { x: 0, y: 0 }, data: { kind: "trigger", label: "Start", config: {} } },
    {
      id: "m",
      type: "workflow",
      position: { x: 200, y: 0 },
      data: { kind: "template", label: "Greeting", config: { template: "Hello, {{input}}!" } },
    },
    {
      id: "o",
      type: "workflow",
      position: { x: 400, y: 0 },
      data: { kind: "output", label: "Result", config: { label: "Result" } },
    },
  ],
  edges: [
    { id: "t-m", source: "t", target: "m" },
    { id: "m-o", source: "m", target: "o" },
  ],
};

test("serves offered workflows over stdio, as an MCP client starts it", async () => {
  const data = await mkdtemp(path.join(tmpdir(), "tributary-stdio-"));
  const workflows = path.join(data, "workflows");

  await mkdir(workflows);
  await writeFile(path.join(workflows, "greet.json"), JSON.stringify(workflow));

  const client = new Client({
    name: "e2e",
    version: "1.0.0",
  });
  try {
    // Started from another folder, as Claude Desktop would.
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.resolve("scripts/mcp-stdio.js")],
        cwd: tmpdir(),
        env: {
          PATH: process.env.PATH ?? "",
          MOCK_CLAUDE: "1",
          WORKFLOWS_DIR: workflows,
          RUNS_DIR: path.join(data, "runs"),
        },
        stderr: "ignore",
      }),
    );

    const { tools } = await client.listTools();

    expect(tools.map((tool) => tool.name)).toEqual(["get_workflow_format", "create_workflow", "greet"]);

    const result = await client.callTool({
      name: "greet",
      arguments: { input: "Ada" },
    });

    expect(result).toMatchObject({
      isError: false,
      content: [{ type: "text", text: "Hello, Ada!" }],
    });

    const read = await client.readResource({ uri: "tributary://workflows/greet" });

    expect((read.contents[0] as { text: string }).text).toContain("Hello, Ada!");
    await client.ping();
  } finally {
    await client.close();
    await rm(data, {
      recursive: true,
      force: true,
    });
  }
});
