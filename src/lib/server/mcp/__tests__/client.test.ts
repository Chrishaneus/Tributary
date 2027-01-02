import { NODE_DEFAULTS } from "#lib/common/constants";
import type { McpConfig } from "#lib/common/types";
import {
  callTool,
  closeAll,
  listPrompts,
  listResources,
  listServers,
  listTools,
  probeServer,
  resultText,
} from "#lib/server/mcp/client.ts";
import {
  forgetLoadedServers,
  McpConfigError,
  parseConfig,
} from "#lib/server/mcp/config.ts";
import { fillArguments, runMcpTool } from "#lib/server/nodes/mcp.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => new AbortController().signal;
const testServer = path.resolve("tests/fixtures/mcp-test-server.mjs");

beforeAll(async () => {
  process.env.MCP_CONFIG = path.join(testFolder, "mcp.json");
  process.env.SECRET_MCP_TEST = "from a secret";
  await writeFile(
    process.env.MCP_CONFIG,
    JSON.stringify({
      mcpServers: {
        test: { command: process.execPath, args: [testServer], env: { TEST_VALUE: "{{secret.MCP_TEST}}" } },
        remote: { url: "http://169.254.169.254/mcp" },
      },
    }),
  );
});

afterAll(async () => {
  await closeAll();
  delete process.env.SECRET_MCP_TEST;
});

describe("MCP client", () => {
  it("lists the configured servers", async () => {
    expect(await listServers()).toEqual([
      { name: "test", type: "stdio" },
      { name: "remote", type: "http" },
    ]);
  });

  it("keeps the newer connection when an older one fails after it was made", async () => {
    const file = path.join(testFolder, "replaced.json");
    const use = (server: object) => writeFile(file, JSON.stringify({ mcpServers: { replaced: server } }));
    const before = process.env.MCP_CONFIG;
    const ask = () =>
      callTool({
        server: "replaced",
        tool: "env",
        args: {},
        signal: signal(),
        policy: open,
      });

    process.env.MCP_CONFIG = file;
    forgetLoadedServers();

    // Ends by itself after a while, without ever answering.
    await use({
      command: process.execPath,
      args: ["-e", "setTimeout(() => process.exit(1), 1500)"],
    });
    const failing = listTools("replaced", open).catch((error: Error) => error);

    await new Promise((resolve) => setTimeout(resolve, 200));
    await use({
      command: process.execPath,
      args: [testServer],
      env: { TEST_VALUE: "newer" },
    });
    forgetLoadedServers();
    await ask();
    const { __mcpConnections: connections } = globalThis as unknown as { __mcpConnections: Map<string, unknown> };
    const newer = connections.get("replaced");

    expect(await failing).toBeInstanceOf(Error);
    expect(newer).toBeDefined();
    expect(connections.get("replaced")).toBe(newer);

    process.env.MCP_CONFIG = before;
    forgetLoadedServers();
  });

  it("lists a local server's tools", async () => {
    const tools = await listTools("test", open);

    expect(tools.map((tool) => tool.name)).toEqual(["echo", "add", "fail", "env"]);
    expect(tools[0].inputSchema.properties).toHaveProperty("text");
  });

  it("calls tools, with structured results as JSON, secrets in env, and errors thrown", async () => {
    expect(
      await callTool({
        server: "test",
        tool: "echo",
        args: { text: "hi" },
        signal: signal(),
        policy: open,
      }),
    ).toBe("echo: hi");
    expect(
      JSON.parse(
        await callTool({
          server: "test",
          tool: "add",
          args: { a: 2, b: 3 },
          signal: signal(),
          policy: open,
        }),
      ),
    ).toEqual({
      sum: 5,
    });
    expect(
      await callTool({
        server: "test",
        tool: "env",
        args: {},
        signal: signal(),
        policy: open,
      }),
    ).toBe("from a secret");
    await expect(
      callTool({
        server: "test",
        tool: "fail",
        args: {},
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow("This tool always fails.");
  });

  it("probes settings that aren't saved, without keeping the connection", async () => {
    const tools = await probeServer(
      "draft",
      {
        type: "stdio",
        command: process.execPath,
        args: [testServer],
        env: {},
      },
      open,
    );

    expect(tools.map((tool) => tool.name)).toEqual(["echo", "add", "fail", "env"]);
    await expect(
      probeServer(
        "draft",
        {
          type: "http",
          url: "http://169.254.169.254/mcp",
          headers: {},
        },
        open,
      ),
    ).rejects.toThrow('Couldn\'t connect to the MCP server "draft"');
  });

  it("follows the network rules for remote servers, and names unknown servers", async () => {
    await expect(listTools("remote", open)).rejects.toThrow(/Couldn't connect to the MCP server "remote".*link-local/);
    await expect(listTools("nope", open)).rejects.toThrow(/no MCP server called "nope"/);
  });
});

describe("MCP servers file", () => {
  it("accepts local and remote servers and rejects mistakes", () => {
    expect(
      parseConfig({ mcpServers: { a: { command: "x" }, b: { url: "https://h/mcp", headers: { A: "1" } } } }),
    ).toEqual({
      a: { type: "stdio", command: "x", args: [], env: {} },
      b: { type: "http", url: "https://h/mcp", headers: { A: "1" } },
    });
    expect(() => parseConfig({ mcpServers: { "bad name": { command: "x" } } })).toThrow(McpConfigError);
    expect(() => parseConfig({ mcpServers: { a: {} } })).toThrow(/needs a "url"/);
    expect(() => parseConfig({ mcpServers: { a: { url: "ftp://x" } } })).toThrow(/http/);
    expect(() => parseConfig({ mcpServers: { a: { command: "x", args: [1] } } })).toThrow(/list of text/);
  });

  it("turns results into text", () => {
    expect(
      resultText({
        content: [
          { type: "text", text: "a" },
          { type: "image", mimeType: "image/png" },
        ],
      }),
    ).toBe("a\n[image image/png]");
  });
});

const node = (patch: Partial<McpConfig>): McpConfig => ({ ...NODE_DEFAULTS.mcp.config, server: "test", ...patch });

describe("MCP tool node", () => {
  const render = (text: string) => text.replaceAll("{{input}}", "42").replaceAll("{{node.list}}", '["a","b"]');
  const schema = {
    type: "object" as const,
    properties: { count: { type: "number" }, text: { type: "string" }, tags: { type: "array" } },
  };

  it("fills placeholders in text values, and turns a lone placeholder into the type the tool expects", () => {
    expect(
      fillArguments(
        '{ "count": "{{input}}", "text": "{{input}}", "tags": "{{node.list}}", "nested": { "a": "n={{input}}" }, "n": 1 }',
        render,
        schema,
      ),
    ).toEqual({
      count: 42,
      text: "42",
      tags: ["a", "b"],
      nested: { a: "n=42" },
      n: 1,
    });
    // Text that isn't JSON stays text.
    expect(fillArguments('{ "count": "{{input}}" }', () => "many", schema)).toEqual({ count: "many" });
  });

  it("explains arguments that aren't a JSON object", () => {
    expect(() => fillArguments("{ count: 1 }", render)).toThrow(/aren't valid JSON/);
    expect(() => fillArguments("[1]", render)).toThrow(/must be a JSON object/);
    expect(fillArguments("", render)).toEqual({});
  });

  it("calls the tool with the filled-in arguments", async () => {
    const calls: unknown[] = [];
    const result = await runMcpTool({
      config: node({
        tool: "add",
        arguments: '{ "a": "{{input}}", "b": 1 }',
      }),
      render,
      signal: signal(),
      policy: open,
      onToolCall: (call) => calls.push(call),
    });

    expect(JSON.parse(result.text)).toEqual({ sum: 43 });
    const call = { name: "test › add", ok: true, input: '{\n  "a": 42,\n  "b": 1\n}', result: result.text };

    expect(result.meta).toEqual({
      server: "test",
      action: "tool",
      tool: "add",
      toolCalls: [call],
    });
    expect(calls).toEqual([call]);

    // A failed call is recorded too, with the error.
    calls.length = 0;
    await expect(
      runMcpTool({
        config: node({ tool: "fail" }),
        render,
        signal: signal(),
        policy: open,
        onToolCall: (call) => calls.push(call),
      }),
    ).rejects.toThrow();
    expect(calls).toEqual([
      expect.objectContaining({
        name: "test › fail",
        ok: false,
      }),
    ]);
    await expect(
      runMcpTool({
        config: node({ tool: "nope" }),
        render,
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow(/has no tool called "nope"/);
  });

  it("reads resources, with placeholders in the URI", async () => {
    expect(await listResources("test", open)).toEqual([
      { uri: "test://note", name: "note", title: "A note", description: "A short note.", mimeType: "text/plain" },
      { uri: "test://greeting/{name}", name: "greeting", description: "A greeting for someone.", template: true },
    ]);

    const note = await runMcpTool({
      config: node({
        action: "resource",
        uri: "test://note",
      }),
      render,
      signal: signal(),
      policy: open,
    });

    expect(note.text).toBe("A note from the test server.");

    const greeting = await runMcpTool({
      config: node({
        action: "resource",
        uri: "test://greeting/{{input}}",
      }),
      render,
      signal: signal(),
      policy: open,
    });

    expect(greeting.text).toBe("Hello, 42!");
    expect(greeting.meta).toMatchObject({
      action: "resource",
      uri: "test://greeting/42",
    });
  });

  it("gets prompts, with text arguments", async () => {
    expect(await listPrompts("test", open)).toEqual([
      {
        name: "review",
        description: "Asks for a review of some text.",
        arguments: [{ name: "text", description: "What to review", required: true }],
      },
    ]);

    const result = await runMcpTool({
      config: node({
        action: "prompt",
        prompt: "review",
        arguments: '{ "text": "{{input}}" }',
      }),
      render,
      signal: signal(),
      policy: open,
    });

    expect(result.text).toBe("Please review this:\n\n42");
    expect(result.meta.toolCalls).toEqual([
      { name: "test › prompt review", ok: true, input: '{\n  "text": "42"\n}', result: "Please review this:\n\n42" },
    ]);
  });
});
