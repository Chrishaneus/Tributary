import { describe, expect, it } from "vitest";
import { emptyForm, formFrom, parsePairs, serverFrom, serverSummary } from "#lib/client/mcp-settings.ts";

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
