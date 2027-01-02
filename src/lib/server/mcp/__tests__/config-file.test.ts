import { HIDDEN_VALUE } from "#lib/common/constants";
import {
  draftServer,
  mayChangeServers,
  readServerSettings,
  removeServer,
  saveServer,
} from "#lib/server/mcp/config-file.ts";
import { loadServers } from "#lib/server/mcp/config.ts";
import { newFolder } from "#lib/testing/test-folder.ts";
import {
  readFile,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";

let file: string;
const fileContents = async () => JSON.parse(await readFile(file, "utf8"));

beforeEach(async () => {
  file = path.join(newFolder(), "nested", "mcp.json");
  process.env.MCP_CONFIG = file;
});

async function seed(raw: unknown) {
  await saveServer({
    name: "seed",
    type: "http",
    url: "https://seed.example/mcp",
    headers: {},
  });
  await writeFile(file, JSON.stringify(raw));
}

describe("MCP servers settings", () => {
  it("starts with no file and creates it, only readable by its owner, on the first save", async () => {
    expect(await readServerSettings()).toEqual([]);
    const saved = await saveServer({
      name: "files",
      type: "stdio",
      command: " npx ",
      args: ["-y", "server"],
      env: {},
      cwd: " ",
    });

    expect(saved).toEqual({
      name: "files",
      type: "stdio",
      command: "npx",
      args: ["-y", "server"],
      env: {},
    });
    expect(await fileContents()).toEqual({ mcpServers: { files: { command: "npx", args: ["-y", "server"] } } });
    expect((await stat(file)).mode & 0o777).toBe(0o600);

    // Workflows see the new server straight away.
    expect(Object.keys(await loadServers())).toEqual(["files"]);
  });

  it("hides header values and key-like env values, unless they only use secrets", async () => {
    await seed({
      mcpServers: {
        local: { command: "node", env: { DEBUG: "1", API_TOKEN: "abc", GITHUB_KEY: "{{secret.GH}}" } },
        remote: { url: "https://x.example/mcp", headers: { Authorization: "Bearer abc", "X-Key": "{{secret.K}}" } },
      },
    });
    expect(await readServerSettings()).toEqual([
      {
        name: "local",
        type: "stdio",
        command: "node",
        args: [],
        env: { DEBUG: "1", API_TOKEN: HIDDEN_VALUE, GITHUB_KEY: "{{secret.GH}}" },
      },
      {
        name: "remote",
        type: "http",
        url: "https://x.example/mcp",
        headers: { Authorization: HIDDEN_VALUE, "X-Key": "{{secret.K}}" },
      },
    ]);
  });

  it("keeps hidden values, the server's place and fields it doesn't use when a server is renamed", async () => {
    await seed({
      other: true,
      mcpServers: {
        a: { url: "https://a.example/mcp" },
        b: { type: "http", url: "https://b.example/mcp", headers: { Authorization: "Bearer abc" }, note: "mine" },
        c: { command: "node" },
      },
    });

    await saveServer(
      {
        name: "renamed",
        type: "http",
        url: "https://b2.example/mcp",
        headers: { Authorization: HIDDEN_VALUE },
      },
      "b",
    );
    expect(await fileContents()).toEqual({
      other: true,
      mcpServers: {
        a: { url: "https://a.example/mcp" },
        renamed: {
          note: "mine",
          type: "http",
          url: "https://b2.example/mcp",
          headers: { Authorization: "Bearer abc" },
        },
        c: { command: "node" },
      },
    });
  });

  it("asks for a hidden value again when it has no value to keep", async () => {
    await seed({ mcpServers: { a: { url: "https://a.example/mcp", headers: { Authorization: "Bearer abc" } } } });
    await expect(
      saveServer(
        {
          name: "a",
          type: "http",
          url: "https://a.example/mcp",
          headers: { "X-Api-Key": HIDDEN_VALUE },
        },
        "a",
      ),
    ).rejects.toThrow("Type the value of the header X-Api-Key again.");
  });

  it("keeps an OAuth app's client ID and scopes in view, its secret hidden, and other apps' fields", async () => {
    await seed({
      mcpServers: {
        a: {
          url: "https://a.example/mcp",
          oauth: { clientId: "app-1", clientSecret: "plain", scope: "read", callbackPort: 8080 },
        },
        b: { url: "https://b.example/mcp", oauth: { clientId: "app-2", clientSecret: "{{secret.B}}" } },
      },
    });

    const [first, second] = await readServerSettings();

    expect(first).toMatchObject({ oauth: { clientId: "app-1", clientSecret: HIDDEN_VALUE, scope: "read" } });
    expect(second).toMatchObject({ oauth: { clientId: "app-2", clientSecret: "{{secret.B}}" } });

    // Sending the hidden secret back keeps it, and Claude Code's callbackPort stays.
    await saveServer(
      {
        ...first,
        oauth: { clientId: "app-1", clientSecret: HIDDEN_VALUE, scope: "read write" },
      },
      "a",
    );
    expect((await fileContents()).mcpServers.a.oauth).toEqual({
      clientId: "app-1",
      clientSecret: "plain",
      scope: "read write",
      callbackPort: 8080,
    });
    expect((await loadServers()).a).toMatchObject({ oauth: { clientId: "app-1", scope: "read write" } });

    // A hidden secret doesn't carry over to another client ID; no client ID drops the app.
    await expect(
      saveServer(
        {
          ...first,
          oauth: { clientId: "app-9", clientSecret: HIDDEN_VALUE },
        },
        "a",
      ),
    ).rejects.toThrow("Type the OAuth client secret again");
    await expect(
      saveServer(
        {
          ...first,
          oauth: { clientId: "", scope: "x" },
        },
        "a",
      ),
    ).rejects.toThrow("Enter the OAuth client ID");
    await saveServer(
      {
        ...first,
        oauth: { clientId: "  " },
      },
      "a",
    );
    expect((await fileContents()).mcpServers.a.oauth).toEqual({ callbackPort: 8080 });
    await expect(seed({ mcpServers: { c: { url: "https://c.example", oauth: { scope: "x" } } } })).resolves.toBe(
      undefined,
    );
    await expect(loadServers()).rejects.toThrow("mcpServers.c.oauth.clientId must be the client ID");
  });

  it("refuses bad settings, taken names and servers that are gone, and leaves the file alone", async () => {
    await seed({ mcpServers: { a: { command: "node" } } });
    const before = await readFile(file, "utf8");
    const local = { type: "stdio", command: "node", args: [], env: {} };

    await expect(
      saveServer({
        ...local,
        name: "has space",
      }),
    ).rejects.toThrow("Give the server a name");
    await expect(
      saveServer({
        ...local,
        name: "b",
        command: " ",
      }),
    ).rejects.toThrow("Enter the command to run.");
    await expect(
      saveServer({
        name: "b",
        type: "http",
        url: "ftp://x",
        headers: {},
      }),
    ).rejects.toThrow("starting with http:// or https://");
    await expect(
      saveServer({
        ...local,
        name: "a",
      }),
    ).rejects.toThrow('There\'s already a server called "a".');
    await expect(
      saveServer(
        {
          ...local,
          name: "b",
        },
        "gone",
      ),
    ).rejects.toThrow('no MCP server called "gone"');
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("won't write over a file it can't read", async () => {
    await seed({});
    await writeFile(file, "{ not json");
    await expect(readServerSettings()).rejects.toThrow("isn't valid JSON");
    await expect(
      saveServer({
        name: "a",
        type: "stdio",
        command: "node",
        args: [],
        env: {},
      }),
    ).rejects.toThrow("isn't valid JSON");
    expect(await readFile(file, "utf8")).toBe("{ not json");
  });

  it("builds unsaved settings for a test, with hidden values from the saved server", async () => {
    await seed({ mcpServers: { a: { command: "node", env: { API_TOKEN: "abc" } } } });
    const before = await readFile(file, "utf8");

    expect(
      await draftServer(
        {
          name: "b",
          type: "stdio",
          command: "node",
          args: ["x"],
          env: { API_TOKEN: HIDDEN_VALUE },
        },
        "a",
      ),
    ).toEqual({
      type: "stdio",
      command: "node",
      args: ["x"],
      env: { API_TOKEN: "abc" },
    });
    await expect(
      draftServer({
        name: "b",
        type: "stdio",
        command: "node",
        args: [],
        env: { API_TOKEN: HIDDEN_VALUE },
      }),
    ).rejects.toThrow("Type the value of the variable API_TOKEN again.");
    expect(await readFile(file, "utf8")).toBe(before);
  });

  it("removes a server", async () => {
    await seed({ mcpServers: { a: { command: "node" }, b: { command: "node" } } });
    await removeServer("a");
    expect(await fileContents()).toEqual({ mcpServers: { b: { command: "node" } } });
    await expect(removeServer("a")).rejects.toThrow('no MCP server called "a"');
  });

  it("keeps both changes when two are made at the same moment", async () => {
    await seed({ mcpServers: { old: { command: "node" } } });
    const server = (name: string) => ({ name, type: "stdio", command: "node", args: [], env: {} });

    await Promise.all([saveServer(server("a")), saveServer(server("b")), removeServer("old")]);
    expect(Object.keys((await fileContents()).mcpServers)).toEqual(["a", "b"]);
  });

  it("only lets loopback addresses change servers without a password", () => {
    for (const host of ["localhost", "localhost:3000", "127.0.0.1:5173", "[::1]:3000"]) {
      expect(mayChangeServers(host, false)).toBe(true);
    }

    for (const host of [null, "evil.example", "localhost.evil.example", "192.168.1.5:3000", "127.0.0.1.nip.io"]) {
      expect(mayChangeServers(host, false)).toBe(false);
    }

    expect(mayChangeServers("evil.example", true)).toBe(true);
  });
});
