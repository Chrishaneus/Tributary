import { describe, expect, it } from "vitest";
import {
  emptyForm,
  formFrom,
  parsePairs,
  parseServerSnippet,
  serverFrom,
  serverSummary,
} from "#lib/client/mcp-settings.ts";

describe("MCP server form", () => {
  it("turns a local server into a form and back", () => {
    const server = {
      name: "files",
      type: "stdio" as const,
      command: "npx",
      args: ["-y", "@modelcontextprotocol/server-filesystem", "/tmp/my notes"],
      env: { DEBUG: "1", TOKEN: "a=b" },
      cwd: "/srv",
    };
    const form = formFrom(server);
    expect(form).toMatchObject({
      args: "-y\n@modelcontextprotocol/server-filesystem\n/tmp/my notes",
      env: "DEBUG=1\nTOKEN=a=b",
    });
    expect(serverFrom(form)).toEqual(server);
    expect(serverSummary(server)).toBe('npx -y @modelcontextprotocol/server-filesystem "/tmp/my notes"');
  });

  it("turns a remote server into a form and back", () => {
    const server = {
      name: "r",
      type: "http" as const,
      url: "https://x.example/mcp",
      headers: { Authorization: "Bearer {{secret.T}}" },
    };
    expect(formFrom(server).headers).toBe("Authorization: Bearer {{secret.T}}");
    expect(serverFrom(formFrom(server))).toEqual(server);
    expect(serverSummary(server)).toBe("https://x.example/mcp");
  });

  it("skips blank lines, trims what it should and leaves out an empty folder", () => {
    const form = {
      ...emptyForm(),
      name: " a ",
      command: " node ",
      args: "server.js\n\n  \r\n--x\r",
      env: "\nA= spaced \n",
    };
    expect(serverFrom(form)).toEqual({
      name: "a",
      type: "stdio",
      command: "node",
      args: ["server.js", "--x"],
      env: { A: " spaced " },
    });
    expect(parsePairs("X-Key:  abc  ", ":", "header")).toEqual({ "X-Key": "abc" });
  });

  it("says which line it can't read", () => {
    expect(() => parsePairs("A=1\nnope", "=", "environment variable")).toThrow(
      'Write each environment variable as NAME=value: "nope".',
    );
    expect(() => parsePairs(": no name", ":", "header")).toThrow('Write each header as NAME: value: ": no name".');
  });
});

describe("pasted server JSON", () => {
  const github = { command: "npx", args: ["-y", "server-github"], env: { GITHUB_TOKEN: "x", PORT: 3 } };
  const expected = {
    name: "github",
    type: "stdio",
    command: "npx",
    args: ["-y", "server-github"],
    env: { GITHUB_TOKEN: "x", PORT: "3" },
  };

  it("reads Claude Desktop's and VS Code's files, and bare entries", () => {
    expect(parseServerSnippet(JSON.stringify({ mcpServers: { github } }))).toEqual([expected]);
    expect(parseServerSnippet(JSON.stringify({ servers: { github } }))).toEqual([expected]);
    expect(parseServerSnippet(`"github": ${JSON.stringify(github)},\n`)).toEqual([expected]);
  });

  it("reads a server without a name, and remote servers", () => {
    expect(parseServerSnippet('{ "type": "http", "url": "https://x.example/mcp" }')).toEqual([
      { name: "", type: "http", url: "https://x.example/mcp", headers: {} },
    ]);
  });

  it("reads several servers and skips entries that aren't servers", () => {
    const text = JSON.stringify({ mcpServers: { a: { command: "a" }, b: { url: "https://b" }, c: { note: 1 } } });
    expect(parseServerSnippet(text).map((s) => s.name)).toEqual(["a", "b"]);
  });

  it("explains what's wrong", () => {
    expect(() => parseServerSnippet("not json")).toThrow("That isn't JSON");
    expect(() => parseServerSnippet('{"a": 1}')).toThrow("No servers in that JSON");
  });
});
