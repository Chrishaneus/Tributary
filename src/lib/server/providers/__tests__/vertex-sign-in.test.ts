import { clearGoogleTokens } from "#lib/server/nodes/cloud/google-auth.ts";
import { generateKeyPairSync } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  afterAll,
  beforeAll,
  expect,
  it,
  vi,
} from "vitest";

vi.mock("$app/env/private", () => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

const { claudeClient } = await import("#lib/server/providers/claude-clients.ts");

/** What each request to Vertex AI was signed in with. */
const sent: (string | undefined)[] = [];
let tokens = 0;
let server: Server;

beforeAll(async () => {
  server = createServer((request, response) => {
    response.setHeader("content-type", "application/json");
    if (request.url === "/token") {
      // Google's tokens last an hour; the app stops using one a minute before.
      response.end(
        JSON.stringify({
          access_token: `token-${++tokens}`,
          expires_in: 3600,
        }),
      );
      return;
    }

    sent.push(request.headers.authorization);
    response.end(
      JSON.stringify({
        type: "message",
        role: "assistant",
        model: "m",
        content: [],
        usage: {},
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));

  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

  vi.stubEnv("ANTHROPIC_VERTEX_BASE_URL", url);
  vi.stubEnv(
    "SECRET_VERTEX_KEY",
    JSON.stringify({
      type: "service_account",
      client_email: "app@acme.iam",
      private_key: privateKey.export({
        type: "pkcs8",
        format: "pem",
      }),
      token_uri: `${url}/token`,
    }),
  );
});

afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  clearGoogleTokens();
  server.close();
});

it("signs in to Vertex AI with the service account's key, again once the token runs out", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  const client = await claudeClient({
    provider: { id: "gcp", kind: "vertex", label: "", region: "global", projectId: "acme", keySecret: "VERTEX_KEY" },
    model: "claude-opus-5-6",
    signal: new AbortController().signal,
    policy: () => ({ blockPrivate: false, allowedHosts: [] }),
  });
  const ask = () =>
    client.beta.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 10,
      messages: [{ role: "user", content: "hi" }],
    });

  await ask();
  await ask();
  vi.setSystemTime(Date.now() + 61 * 60_000);
  await ask();

  expect(sent).toEqual(["Bearer token-1", "Bearer token-1", "Bearer token-2"]);
});
