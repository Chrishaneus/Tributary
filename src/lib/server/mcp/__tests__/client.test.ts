import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { callTool, closeAll, listServers, listTools, probeServer, resultText } from "#lib/server/mcp/client.ts";
import { McpConfigError, parseConfig } from "#lib/server/mcp/config.ts";
import { fillArguments, runMcpTool } from "#lib/server/nodes/mcp.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => new AbortController().signal;
const testServer = path.resolve("tests/fixtures/mcp-test-server.mjs");

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(path.join(os.tmpdir(), "mcp-test-"));
  process.env.MCP_CONFIG = path.join(dir, "mcp.json");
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
  delete process.env.MCP_CONFIG;
  delete process.env.SECRET_MCP_TEST;
  await rm(dir, { recursive: true, force: true });
});

describe("MCP client", () => {
  it("lists the configured servers", async () => {
    expect(await listServers()).toEqual([
      { name: "test", type: "stdio" },
      { name: "remote", type: "http" },
    ]);
  });

  it("lists a local server's tools", async () => {
    const tools = await listTools("test", open);
    expect(tools.map((t) => t.name)).toEqual(["echo", "add", "fail", "env"]);
    expect(tools[0].inputSchema.properties).toHaveProperty("text");
  });

  it("calls tools, with structured results as JSON, secrets in env, and errors thrown", async () => {
    expect(await callTool("test", "echo", { text: "hi" }, { signal: signal(), policy: open })).toBe("echo: hi");
    expect(JSON.parse(await callTool("test", "add", { a: 2, b: 3 }, { signal: signal(), policy: open }))).toEqual({
      sum: 5,
    });
    expect(await callTool("test", "env", {}, { signal: signal(), policy: open })).toBe("from a secret");
    await expect(callTool("test", "fail", {}, { signal: signal(), policy: open })).rejects.toThrow(
      "This tool always fails.",
    );
  });

  it("probes settings that aren't saved, without keeping the connection", async () => {
    const tools = await probeServer(
      "draft",
      { type: "stdio", command: process.execPath, args: [testServer], env: {} },
      open,
    );
    expect(tools.map((t) => t.name)).toEqual(["echo", "add", "fail", "env"]);
    await expect(
      probeServer("draft", { type: "http", url: "http://169.254.169.254/mcp", headers: {} }, open),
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
    ).toEqual({ count: 42, text: "42", tags: ["a", "b"], nested: { a: "n=42" }, n: 1 });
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
    const result = await runMcpTool(
      { server: "test", tool: "add", arguments: '{ "a": "{{input}}", "b": 1 }', timeoutSeconds: 0 },
      render,
      signal(),
      open,
      (call) => calls.push(call),
    );
    expect(JSON.parse(result.text)).toEqual({ sum: 43 });
    const call = { name: "test › add", ok: true, input: '{\n  "a": 42,\n  "b": 1\n}', result: result.text };
    expect(result.meta).toEqual({ server: "test", tool: "add", toolCalls: [call] });
    expect(calls).toEqual([call]);

    // A failed call is recorded too, with the error.
    calls.length = 0;
    await expect(
      runMcpTool({ server: "test", tool: "fail", arguments: "{}", timeoutSeconds: 0 }, render, signal(), open, (c) =>
        calls.push(c),
      ),
    ).rejects.toThrow();
    expect(calls).toEqual([expect.objectContaining({ name: "test › fail", ok: false })]);
    await expect(
      runMcpTool({ server: "test", tool: "nope", arguments: "{}", timeoutSeconds: 0 }, render, signal(), open),
    ).rejects.toThrow(/has no tool called "nope"/);
  });
});
