import {
  fillSecrets,
  hideSecrets,
  loadSavedSecrets,
  secretsFile,
} from "#lib/server/security";
import {
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({
  ANTHROPIC_API_KEY: undefined,
  APP_PASSWORD: "",
  CLAUDE_SIGN_IN: "auto",
  MOCK_CLAUDE: true,
  NO_SCHEDULES: true,
}));

vi.mock("$app/env/private", () => env);

const { GET } = await import("../secrets/+server");
const { DELETE, PUT } = await import("../secrets/[variable]/+server");
const { getClient } = await import("#lib/server/claude/client-instance.ts");

const call = async (
  handler: unknown,
  variable = "",
  {
    value,
    host = "localhost:3000",
    address = "127.0.0.1",
  }: {
    value?: string;
    host?: string;
    address?: string;
  } = {},
) => {
  const request = new Request(`http://${host}/api/secrets/${variable}`, {
    method: value === undefined ? "DELETE" : "PUT",
    headers: { host, "content-type": "application/json" },
    ...(value === undefined ? {} : { body: JSON.stringify({ value }) }),
  });
  const response = await (handler as (event: unknown) => Promise<Response>)({
    request,
    getClientAddress: () => address,
    params: { variable },
  });
  const text = await response.text();

  return { status: response.status, text, body: JSON.parse(text) };
};
const TOKEN = "SECRET_PAGE_TOKEN";
const mine = { variable: TOKEN, source: "app", shadowed: false };

beforeEach(() => vi.stubEnv("ANTHROPIC_API_KEY", ""));

afterEach(async () => {
  for (const variable of [TOKEN, "ANTHROPIC_API_KEY"]) {
    await call(DELETE, variable);
  }

  vi.unstubAllEnvs();
  await rm(secretsFile(), { force: true });
});

describe("/api/secrets", () => {
  it("saves a secret that works at once, and never sends its value back", async () => {
    const { status, text, body } = await call(PUT, TOKEN, { value: "  first-value\n" });

    expect(status).toBe(200);
    expect(body).toMatchObject({ canEdit: true });
    expect(body.secrets).toContainEqual(mine);
    expect(text + (await call(GET)).text).not.toContain("first-value");
    expect(fillSecrets("Bearer {{secret.PAGE_TOKEN}}")).toBe("Bearer first-value");
    expect(hideSecrets("It said first-value")).toBe("It said [secret PAGE_TOKEN]");
    expect((await stat(secretsFile())).mode & 0o777).toBe(0o600);

    await call(PUT, TOKEN, { value: "second-value" });
    expect(fillSecrets("{{secret.PAGE_TOKEN}}")).toBe("second-value");

    expect((await call(DELETE, TOKEN)).body.secrets).not.toContainEqual(mine);
    expect(() => fillSecrets("{{secret.PAGE_TOKEN}}")).toThrow("Settings › Secrets");
    expect(await readFile(secretsFile(), "utf8")).not.toContain("value");
  });

  it("keeps what the environment sets, and says that a saved copy isn't used", async () => {
    vi.stubEnv(TOKEN, "from-environment");

    const { body } = await call(PUT, TOKEN, { value: "from-app" });

    expect(body.secrets).toContainEqual({
      variable: TOKEN,
      source: "environment",
      shadowed: true,
    });
    expect(fillSecrets("{{secret.PAGE_TOKEN}}")).toBe("from-environment");
    expect((await call(DELETE, TOKEN)).body.secrets).toContainEqual({
      ...mine,
      source: "environment",
    });
    expect(process.env[TOKEN]).toBe("from-environment");
  });

  it("uses a Claude API key from the next request on", async () => {
    await call(PUT, "ANTHROPIC_API_KEY", { value: "claude-key-1" });
    expect(getClient().apiKey).toBe("claude-key-1");

    await call(PUT, "ANTHROPIC_API_KEY", { value: "claude-key-2" });
    expect(getClient().apiKey).toBe("claude-key-2");
  });

  it("saves nothing but secrets, and nothing empty or too long", async () => {
    for (const variable of ["NODE_OPTIONS", "APP_PASSWORD", "SECRET_", "SECRET_a-b", "__proto__"]) {
      expect((await call(PUT, variable, { value: "x" })).status, variable).toBe(400);
    }

    expect((await call(PUT, TOKEN, { value: "  " })).body.message).toBe("Enter the secret's value.");
    expect((await call(PUT, TOKEN, { value: "x".repeat(50_001) })).status).toBe(400);
    expect(process.env.NODE_OPTIONS ?? "").not.toBe("x");
  });

  it("refuses changes at another address without a password", async () => {
    const host = "rebound.example";

    expect(
      (
        await call(PUT, TOKEN, {
          value: "x",
          host,
        })
      ).status,
    ).toBe(403);
    expect((await call(DELETE, TOKEN, { host })).status).toBe(403);
    expect((await call(GET, "", { host })).body.canEdit).toBe(false);
  });

  it("refuses changes from another machine that says it asks for localhost", async () => {
    const address = "192.168.1.20";

    expect((await call(DELETE, TOKEN, { address })).status).toBe(403);
    expect((await call(GET, "", { address })).body.canEdit).toBe(false);
    expect((await call(GET)).body.canEdit).toBe(true);
  });
});

describe("with a keychain", () => {
  const reverse = (text: string) => [...text].reverse().join("");

  beforeEach(() =>
    vi.stubGlobal("__secretCipher", {
      encrypt: reverse,
      decrypt: reverse,
    }),
  );
  afterEach(() => vi.unstubAllGlobals());

  it("encrypts what's saved, and what was saved before", async () => {
    await writeFile(secretsFile(), JSON.stringify({ [TOKEN]: "saved-before" }));
    loadSavedSecrets();
    expect(process.env[TOKEN]).toBe("saved-before");
    await expect.poll(() => readFile(secretsFile(), "utf8")).toContain("erofeb-devas");
    expect(await readFile(secretsFile(), "utf8")).not.toContain("saved-before");

    expect((await call(PUT, TOKEN, { value: "new-value" })).body.isEncrypted).toBe(true);
    expect(await readFile(secretsFile(), "utf8")).not.toContain("new-value");
    delete process.env[TOKEN];
    loadSavedSecrets();
    expect(process.env[TOKEN]).toBe("new-value");
  });

  it("leaves a secret unset, and in the file, where it can't be decrypted", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await call(PUT, TOKEN, { value: "sealed-value" });
    const before = await readFile(secretsFile(), "utf8");

    delete process.env[TOKEN];
    vi.unstubAllGlobals();
    loadSavedSecrets();

    expect(process.env[TOKEN]).toBeUndefined();
    expect(String(log.mock.calls[0])).toContain(`Couldn't decrypt the saved ${TOKEN}`);
    expect(await readFile(secretsFile(), "utf8")).toBe(before);
  });
});

describe("the token for MCP clients", () => {
  it("turns /mcp on and off without a restart, and can't be easy to guess", async () => {
    vi.stubEnv("MCP_TOKEN", "");
    const { POST } = await import("../../mcp/+server");
    const status = async (token: string) => {
      const url = new URL("http://localhost:3000/mcp");
      const request = new Request(url, {
        method: "POST",
        headers: { authorization: `Bearer ${token}` },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "ping",
        }),
      });

      return (
        await (POST as (event: unknown) => Promise<Response>)({
          request,
          getClientAddress: () => "127.0.0.1",
          url,
        })
      ).status;
    };
    const token = "0123456789abcdef";

    expect(await status(token)).toBe(404);
    expect((await call(PUT, "MCP_TOKEN", { value: "short" })).status).toBe(400);

    await call(PUT, "MCP_TOKEN", { value: token });
    expect(await status(token)).toBe(200);
    expect(await status("0123456789abcdeX")).toBe(401);

    await call(DELETE, "MCP_TOKEN");
    expect(await status(token)).toBe(404);
  });
});

describe("secrets saved earlier", () => {
  it("are set when the app starts, apart from anything that isn't a secret", async () => {
    await writeFile(
      secretsFile(),
      JSON.stringify({
        [TOKEN]: "kept",
        NODE_OPTIONS: "--bad",
        SECRET_ODD: 5,
      }),
    );
    loadSavedSecrets();

    expect(process.env[TOKEN]).toBe("kept");
    expect(process.env.NODE_OPTIONS ?? "").not.toBe("--bad");
    expect(process.env.SECRET_ODD).toBeUndefined();
  });

  it("don't stop the app, or end up in its log, when the file is broken", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    await writeFile(secretsFile(), `{"${TOKEN}": "half-a-val`);
    loadSavedSecrets();

    expect(String(log.mock.calls[0])).toContain("Couldn't read the saved secrets");
    expect(String(log.mock.calls)).not.toContain("half-a-val");
  });
});
