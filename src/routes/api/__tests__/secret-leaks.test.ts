// Every node that uses a secret runs against a server that quotes back what it was sent, the way
// Phabricator quotes a bad API token, and fails. The secret must not show up anywhere a person or a
// log could read it: the streamed run, the saved run, the console, or a route's error reply.
import { NODE_DEFAULTS } from "#lib/common/constants";
import type {
  NodeKind,
  RunEvent,
  Workflow,
} from "#lib/common/types";
import { writeProviders } from "#lib/server/providers/store.ts";
import { writeRepositories } from "#lib/server/repositories/store.ts";
import { getRun, listRuns } from "#lib/server/storage/runs.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import { repositorySettings } from "#lib/testing/repositories.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import * as mcpTools from "../mcp/[server]/tools/+server";
import * as testProvider from "../providers/test/+server";
import * as run from "../run/+server";
import * as testMessage from "../test-message/+server";
import { generateKeyPairSync } from "node:crypto";
import {
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";
import {
  createServer,
  type IncomingMessage,
  type Server,
} from "node:http";
import {
  createServer as createTcpServer,
  type AddressInfo,
  type Server as TcpServer,
} from "node:net";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("#lib/server/claude/client.ts", () => ({ runClaude: vi.fn() }));

/** Every secret's value contains this, so one search finds any of them. */
const SENTINEL = "leak-sentinel";
const secret = (name: string) => `${SENTINEL}-${name.toLowerCase()}-7f3a9c`;

let echo: Server;
let smtp: SMTPServer;
let postgres: TcpServer;
let echoUrl: string;
const logged: string[] = [];

const port = (server: Server | TcpServer) => (server.address() as AddressInfo).port;
const listen = <T extends Server | TcpServer>(server: T) =>
  new Promise<T>((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = [];
  for await (const chunk of request) {
    chunks.push(chunk as Buffer);
  }

  return Buffer.concat(chunks).toString();
}

/**
 * Quotes the request back: its credentials first (so a short error excerpt still has them), then the
 * URL and body. Conduit methods answer 200 with an error, like Phabricator; MCP gets a 500 (a 401
 * would start a sign-in); everything else a 401.
 */
async function quoteBack(
  request: IncomingMessage,
  response: import("node:http").ServerResponse,
) {
  const quoted = [
    request.headers.authorization,
    request.headers["private-token"],
    request.headers["x-amz-security-token"],
    request.headers["x-functions-key"],
    request.headers["x-viber-auth-token"],
    request.headers["x-goog-api-key"],
    request.headers["x-api-key"],
    request.headers["api-key"],
    request.url,
    await bodyOf(request),
  ].join(" ");
  if (request.url!.startsWith("/api/") && !request.url!.startsWith("/api/v4")) {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(
      JSON.stringify({
        result: null,
        error_code: "ERR-QUOTE",
        error_info: quoted,
      }),
    );
  } else {
    response.writeHead(request.url!.startsWith("/mcp") ? 500 : 401, {
      "content-type": "text/plain",
      // Git sends its token only to a server that asks for a sign-in.
      "www-authenticate": "Basic",
    });
    response.end(`Refused: ${quoted}`);
  }
}

/**
 * A Postgres server that asks for the password in clear text, then refuses it, quoting it in the
 * error (protocol v3: AuthenticationCleartextPassword, then an ErrorResponse).
 */
function fakePostgres() {
  return createTcpServer((socket) => {
    let buffer = Buffer.alloc(0);
    let started = false;

    socket.on("data", (data) => {
      // After the refusal, the client says goodbye.
      if (socket.writableEnded) {
        return;
      }

      buffer = Buffer.concat([buffer, Buffer.from(data)]);

      if (!started) {
        if (buffer.length < 4 || buffer.length < buffer.readInt32BE(0)) {
          return;
        }

        buffer = buffer.subarray(buffer.readInt32BE(0));
        started = true;
        const askPassword = Buffer.alloc(9);

        askPassword.write("R");
        askPassword.writeInt32BE(8, 1);
        askPassword.writeInt32BE(3, 5);
        socket.write(askPassword);
        return;
      }

      if (buffer.length < 5 || buffer.length < buffer.readInt32BE(1) + 1) {
        return;
      }

      const password = buffer.subarray(5, buffer.readInt32BE(1)).toString();
      const fields = Buffer.from(`SFATAL\0C28P01\0Mpassword "${password}" is wrong\0\0`);
      const head = Buffer.alloc(5);

      head.write("E");
      head.writeInt32BE(fields.length + 4, 1);
      socket.end(Buffer.concat([head, fields]));
    });
  });
}

beforeAll(async () => {
  echo = await listen(createServer((request, response) => void quoteBack(request, response)));
  echoUrl = `http://127.0.0.1:${port(echo)}`;

  // Services at a fixed address are sent to the quoting server instead.
  const realFetch = globalThis.fetch;

  vi.spyOn(globalThis, "fetch").mockImplementation((input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    return realFetch(FIXED_HOSTS.has(url.hostname) ? `${echoUrl}${url.pathname}${url.search}` : input, init);
  });
  postgres = await listen(fakePostgres());
  smtp = new SMTPServer({
    authOptional: false,
    allowInsecureAuth: true,
    disabledCommands: ["STARTTLS"],
    logger: false,
    onAuth: (
      auth,
      _session,
      done,
    ) => done(new Error(`Wrong password ${auth.password}`)),
  });
  await new Promise<void>((resolve) => smtp.listen(0, "127.0.0.1", resolve));

  const smtpPort = (smtp.server.address() as AddressInfo).port;

  Object.assign(process.env, {
    SECRET_LEAK_GITHUB: secret("github"),
    SECRET_LEAK_GITLAB: secret("gitlab"),
    SECRET_LEAK_PHAB: `api-${secret("phab")}`,
    SECRET_LEAK_HEADER: secret("header"),
    SECRET_LEAK_QUERY: secret("query"),
    SECRET_LEAK_SMTP: `smtp://mailer:${secret("smtp")}@127.0.0.1:${smtpPort}`,
    SECRET_LEAK_DB: `postgres://reader:${secret("db")}@127.0.0.1:${port(postgres)}/app`,
    // Webhook URLs are secrets as a whole; https to a plain-HTTP port fails the TLS handshake.
    SECRET_LEAK_SLACK: `https://127.0.0.1:${port(echo)}/slack/${secret("slack")}`,
    SECRET_LEAK_DISCORD: `https://127.0.0.1:${port(echo)}/discord/${secret("discord")}`,
    SECRET_LEAK_TEAMS: `https://127.0.0.1:${port(echo)}/teams/${secret("teams")}`,
    SECRET_LEAK_MCP: secret("mcp"),
    SECRET_LEAK_REPOSITORY: secret("repository"),
    SECRET_LEAK_WHATSAPP: secret("whatsapp"),
    SECRET_LEAK_VIBER: secret("viber"),
    SECRET_LEAK_OPENAI: secret("openai"),
    SECRET_LEAK_GEMINI: secret("gemini"),
    SECRET_LEAK_FOUNDRY: secret("foundry"),
    SECRET_LEAK_TELEGRAM: `123:${secret("telegram")}`,
    SECRET_LEAK_AWS_KEY: secret("aws-key"),
    SECRET_LEAK_AWS_SECRET: secret("aws-secret"),
    SECRET_LEAK_AWS_TOKEN: secret("aws-token"),
    SECRET_LEAK_AZURE_STORAGE: `AccountName=acct;AccountKey=${Buffer.from(secret("azure-key")).toString("base64")};BlobEndpoint=http://127.0.0.1:${port(echo)}/acct`,
    SECRET_LEAK_AZURE_SAS: `BlobEndpoint=http://127.0.0.1:${port(echo)}/acct;SharedAccessSignature=sv=2021-12-02&sig=${secret("azure-sig")}`,
    SECRET_LEAK_AZURE_FN: secret("azure-fn"),
    // A real key (it signs the sign-in request), with the sentinel in it, whose token address quotes.
    SECRET_LEAK_GCP: JSON.stringify({
      type: "service_account",
      client_email: `${secret("gcp")}@example.iam.gserviceaccount.com`,
      private_key: generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
        type: "pkcs8",
        format: "pem",
      }),
      private_key_id: secret("gcp-key-id"),
      token_uri: `http://127.0.0.1:${port(echo)}/token`,
    }),
  });

  // Providers whose keys are secrets, at the quoting server.
  process.env.PROVIDERS_CONFIG = path.join(testFolder, "providers.json");
  await writeRepositories({
    repositories: [
      repositorySettings({
        name: "leaky",
        remote: `${echoUrl}/acme/leaky.git`,
        tokenSecret: "LEAK_REPOSITORY",
      }),
    ],
  });
  await writeProviders({
    default: "",
    providers: [
      {
        id: "leak-openai",
        kind: "openai",
        label: "",
        baseUrl: `${echoUrl}/v1`,
        apiKeySecret: "LEAK_OPENAI",
        defaultModel: "m",
      },
      { id: "leak-gemini", kind: "gemini", label: "", apiKeySecret: "LEAK_GEMINI", defaultModel: "m" },
      { id: "leak-foundry", kind: "foundry", label: "", baseUrl: `${echoUrl}/anthropic`, apiKeySecret: "LEAK_FOUNDRY" },
    ],
  });

  process.env.MCP_CONFIG = path.join(testFolder, "mcp.json");
  await writeFile(
    process.env.MCP_CONFIG,
    JSON.stringify({
      mcpServers: { quoter: { url: `${echoUrl}/mcp`, headers: { Authorization: "Bearer {{secret.LEAK_MCP}}" } } },
    }),
  );

  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logged.push(
        args
          .map((argument) => (argument instanceof Error ? `${argument.message} ${argument.stack}` : String(argument)))
          .join(" "),
      );
    });
  }
});

afterAll(async () => {
  vi.restoreAllMocks();
  await new Promise((resolve) => echo.close(resolve));
  await new Promise((resolve) => postgres.close(resolve));
  await new Promise<void>((resolve) => smtp.close(resolve));
  for (const key of Object.keys(process.env)) {
    if (key.startsWith("SECRET_LEAK_")) {
      delete process.env[key];
    }
  }
});

/** Hosts of services that can't be pointed elsewhere, whose requests go to the quoting server. */
const FIXED_HOSTS = new Set([
  "api.telegram.org",
  "graph.facebook.com",
  "chatapi.viber.com",
  "generativelanguage.googleapis.com",
]);

/** The node kinds that read a secret, each set up to reach the quoting servers. */
const CASES: {
  name: string;
  kind: NodeKind;
  config: Record<string, unknown>;
  quoted: string | null;
}[] = [
  {
    name: "Git on GitHub",
    kind: "git",
    config: { provider: "github", baseUrl: "{{echo}}", repo: "o/r", action: "list-issues", tokenSecret: "LEAK_GITHUB" },
    quoted: "LEAK_GITHUB",
  },
  {
    name: "Git on GitLab",
    kind: "git",
    config: {
      provider: "gitlab",
      baseUrl: "{{echo}}/api/v4",
      repo: "o/r",
      action: "create-issue",
      title: "T",
      tokenSecret: "LEAK_GITLAB",
    },
    quoted: "LEAK_GITLAB",
  },
  {
    name: "Git on Phabricator",
    kind: "git",
    config: { provider: "phabricator", baseUrl: "{{echo}}", repo: "", action: "list-issues", tokenSecret: "LEAK_PHAB" },
    quoted: "LEAK_PHAB",
  },
  {
    name: "HTTP request, secret in a header",
    kind: "http",
    config: { url: "{{echo}}/data", headers: '{"Authorization": "Bearer {{secret.LEAK_HEADER}}"}' },
    quoted: "LEAK_HEADER",
  },
  {
    name: "HTTP request, secret in the URL and body",
    kind: "http",
    config: { method: "POST", url: "{{echo}}/data?key={{secret.LEAK_QUERY}}", body: "key={{secret.LEAK_QUERY}}" },
    quoted: "LEAK_QUERY",
  },
  {
    name: "Email",
    kind: "email",
    config: { to: "someone@example.com", from: "app@example.com", subject: "Hi", smtpSecret: "LEAK_SMTP" },
    quoted: "LEAK_SMTP",
  },
  {
    name: "Database (Postgres)",
    kind: "database",
    config: { engine: "postgres", connectionSecret: "LEAK_DB", query: "SELECT 1" },
    quoted: "LEAK_DB",
  },
  // The repository is set up in repositories.json, which names the secret; git sends it to the remote.
  {
    name: "Local repository",
    kind: "repository",
    config: { action: "prepare", repository: "leaky", branch: "x" },
    quoted: "LEAK_REPOSITORY",
  },
  { name: "Slack", kind: "slack", config: { webhookSecret: "LEAK_SLACK" }, quoted: null },
  { name: "Discord", kind: "discord", config: { webhookSecret: "LEAK_DISCORD" }, quoted: null },
  { name: "Teams", kind: "teams", config: { webhookSecret: "LEAK_TEAMS" }, quoted: null },
  // The bot token is part of the address, which the server quotes back.
  {
    name: "Telegram",
    kind: "telegram",
    config: { tokenSecret: "LEAK_TELEGRAM", chatId: "1" },
    quoted: "LEAK_TELEGRAM",
  },
  {
    name: "WhatsApp",
    kind: "whatsapp",
    config: { tokenSecret: "LEAK_WHATSAPP", phoneNumberId: "1065", to: "+15550100100" },
    quoted: "LEAK_WHATSAPP",
  },
  { name: "Viber", kind: "viber", config: { tokenSecret: "LEAK_VIBER", receivers: "abc==" }, quoted: "LEAK_VIBER" },
  // Providers' keys are named in providers.json; the Embeddings node calls the provider itself.
  {
    name: "Embeddings (OpenAI-compatible provider)",
    kind: "embeddings",
    config: { provider: "leak-openai", items: "a\nb" },
    quoted: "LEAK_OPENAI",
  },
  {
    name: "Embeddings (Gemini provider)",
    kind: "embeddings",
    config: { provider: "leak-gemini", items: "a\nb" },
    quoted: "LEAK_GEMINI",
  },
  {
    name: "AWS (S3, with a session token)",
    kind: "aws",
    config: {
      action: "s3-get",
      bucket: "reports",
      key: "today.csv",
      endpoint: "{{echo}}",
      accessKeySecret: "LEAK_AWS_KEY",
      secretKeySecret: "LEAK_AWS_SECRET",
      sessionTokenSecret: "LEAK_AWS_TOKEN",
    },
    quoted: "LEAK_AWS_KEY",
  },
  {
    name: "Google Cloud (Cloud Storage)",
    kind: "gcp",
    config: { action: "gcs-get", bucket: "reports", object: "today.csv", keySecret: "LEAK_GCP" },
    // The sign-in request is a signed JWT: only base64 of the key's id and email reach the server.
    quoted: null,
  },
  {
    name: "Azure (Blob Storage, account key)",
    kind: "azure",
    config: { action: "blob-get", container: "reports", blob: "today.csv", storageSecret: "LEAK_AZURE_STORAGE" },
    // Requests are signed with the key: only the signature reaches the server.
    quoted: null,
  },
  {
    name: "Azure (Blob Storage, SAS token)",
    kind: "azure",
    config: { action: "blob-get", container: "reports", blob: "today.csv", storageSecret: "LEAK_AZURE_SAS" },
    quoted: "LEAK_AZURE_SAS",
  },
  {
    name: "Azure Function",
    kind: "azure",
    config: { action: "function-call", url: "{{echo}}/functions/report", functionKeySecret: "LEAK_AZURE_FN" },
    quoted: "LEAK_AZURE_FN",
  },
  {
    name: "MCP tool",
    kind: "mcp",
    config: { server: "quoter", action: "tool", tool: "anything", arguments: "{}" },
    quoted: "LEAK_MCP",
  },
];

/** The settings with {{echo}} replaced by the quoting server's address. */
const withEcho = (config: Record<string, unknown>) =>
  JSON.parse(JSON.stringify(config).replaceAll("{{echo}}", echoUrl)) as Record<string, unknown>;

/** Every file under `dir`, as text. */
async function filesUnder(folder: string): Promise<string> {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  }).catch(() => []);
  const texts = await Promise.all(
    entries.filter((entry) => entry.isFile()).map((entry) => readFile(path.join(entry.parentPath, entry.name), "utf8")),
  );

  return texts.join("\n");
}

const post = (body: unknown) =>
  new Request("http://localhost:3000/api/x", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const call = <T>(
  handler: unknown,
  event: Record<string, unknown>,
) => (handler as (event: unknown) => Promise<T>)(event);

describe("secrets never leave a run", () => {
  it.each(CASES)("$name", async ({ kind, config, quoted }) => {
    const id = `leak-${kind}-${Math.random().toString(36).slice(2, 8)}`;
    const workflow: Workflow = {
      id,
      name: id,
      description: "",
      nodes: [
        {
          id: "t",
          type: "workflow",
          position: { x: 0, y: 0 },
          data: { kind: "trigger", label: "T", config: NODE_DEFAULTS.trigger.config },
        },
        {
          id: "n",
          type: "workflow",
          position: { x: 200, y: 0 },
          data: { kind, label: kind, config: { ...NODE_DEFAULTS[kind].config, ...withEcho(config) } },
        } as Workflow["nodes"][number],
      ],
      edges: [{ id: "e", source: "t", target: "n" }],
    } as Workflow;

    await saveWorkflow(workflow);
    logged.length = 0;

    const response = await call<Response>(run.POST, {
      request: post({
        workflow,
        input: "hello",
      }),
    });
    const streamed = await response.text();
    const events = streamed
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as RunEvent);

    // The node really failed against the server, so the test proves something.
    const end = events.find((event) => event.type === "run-end") as Extract<RunEvent, { type: "run-end" }>;

    expect(end.ok, streamed).toBe(false);

    const nodeError = events.find((event) => event.type === "node-error") as Extract<RunEvent, { type: "node-error" }>;

    expect(nodeError, streamed).toBeDefined();

    // Where the server quoted the secret back, it shows as its name instead.
    // (The Git node hides its own token first, as "[the token]", and Azure a SAS signature as
    // "[the signature]".)
    if (quoted) {
      const label = () => {
        if (kind === "git" || kind === "repository") {
          return "[the token]";
        }

        return /SAS/.test(quoted) ? "[the signature]" : `[secret ${quoted}]`;
      };
      expect(nodeError.error).toContain(label());
    }

    expect(streamed).not.toContain(SENTINEL);

    // The run as history keeps it, and the history database's files as they are on disk.
    const runs = await listRuns(id);
    const saved = JSON.stringify(await Promise.all(runs.map((run) => getRun(id, run.id))));

    expect(saved).toContain(id);
    expect(saved).not.toContain(SENTINEL);
    expect(await filesUnder(process.env.RUNS_DIR!)).not.toContain(SENTINEL);
    expect(logged.join("\n")).not.toContain(SENTINEL);
  });

  it("covers every node kind that reads a secret", () => {
    const kinds = new Set(CASES.map((testCase) => testCase.kind));

    // A secret-reading setting: a *Secret field, or the HTTP and MCP nodes' {{secret.…}} placeholders.
    const reading = (Object.keys(NODE_DEFAULTS) as NodeKind[]).filter(
      (kind) =>
        Object.keys(NODE_DEFAULTS[kind].config).some((key) => /secret$/i.test(key)) ||
        kind === "http" ||
        kind === "mcp",
    );

    // The Agent's tools are the Git and HTTP code tested above.
    expect(reading.filter((kind) => kind !== "agent" && !kinds.has(kind))).toEqual([]);
  });
});

describe("secrets never come back from routes that report errors", () => {
  it("test messages", async () => {
    const response = await call<Response>(testMessage.POST, {
      request: post({
        kind: "email",
        config: {
          ...NODE_DEFAULTS.email.config,
          to: "someone@example.com",
          from: "app@example.com",
          smtpSecret: "LEAK_SMTP",
        },
      }),
    });

    const { message } = await response.json();

    expect(response.status).toBe(502);
    expect(message).toContain("[secret LEAK_SMTP]");
    expect(message).not.toContain(SENTINEL);
  });

  it("a provider's test", async () => {
    for (const id of ["leak-openai", "leak-foundry"]) {
      const { readProviders } = await import("#lib/server/providers/store.ts");
      const provider = (await readProviders()).providers.find((provider) => provider.id === id);
      const response = await call<Response>(testProvider.POST, {
        getClientAddress: () => "127.0.0.1",
        request: new Request("http://localhost:3000/api/providers/test", {
          method: "POST",
          headers: { "content-type": "application/json", host: "localhost:3000" },
          body: JSON.stringify({ provider }),
        }),
      });

      const { message } = await response.json();

      expect(response.status, message).toBe(502);

      // The OpenAI-compatible server's own words come back, with the key hidden.
      if (id === "leak-openai") {
        expect(message).toContain("[secret LEAK_OPENAI]");
      }

      expect(message).not.toContain(SENTINEL);
    }
  });

  it("an MCP server's tools", async () => {
    const response = await call<Response>(mcpTools.GET, { params: { server: "quoter" } });
    const { message } = await response.json();

    expect(response.status).toBe(502);
    expect(message).not.toContain(SENTINEL);
  });
});
