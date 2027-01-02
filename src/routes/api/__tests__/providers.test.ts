import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({
  MOCK_CLAUDE: true,
  ANTHROPIC_API_KEY: "test-key",
  CLAUDE_SIGN_IN: "api",
  APP_PASSWORD: "",
}));

vi.mock("$app/env/private", () => env);

const providers = await import("../providers/+server");
const test = await import("../providers/test/+server");
const { temporaryProviders } = await import("#lib/testing/providers.ts");

temporaryProviders();

const request = (
  method: string,
  body: unknown,
  host = "localhost:3000",
) =>
  new Request(`http://${host}/api/providers`, {
    method,
    headers: { "content-type": "application/json", host },
    body: JSON.stringify(body),
  });

const call = (
  handler: unknown,
  request: Request,
) =>
  (handler as (event: unknown) => Promise<Response>)({
    request,
    getClientAddress: () => "127.0.0.1",
  });
const ollama = {
  id: "ollama",
  kind: "openai",
  label: "",
  baseUrl: "http://localhost:11434/v1",
  defaultModel: "llama3.3",
};

describe("/api/providers", () => {
  it("saves providers and the default, and lists them with the built-in ones", async () => {
    const response = await call(
      providers.PUT,
      request("PUT", {
        default: "ollama",
        providers: [ollama],
      }),
    );

    expect(response.status).toBe(200);

    const body = await response.json();

    expect(body.resolvedDefault).toBe("ollama");
    expect(body.providers.map((provider: { id: string }) => provider.id)).toEqual([
      "anthropic",
      "claude-code",
      "ollama",
    ]);
    expect(body.providers[2]).toMatchObject({
      claude: false,
      features: { embeddings: true, webSearch: false },
    });
  });

  it("refuses settings that aren't complete", async () => {
    const response = await call(
      providers.PUT,
      request("PUT", {
        default: "",
        providers: [{ ...ollama, baseUrl: "" }],
      }),
    );

    expect(response.status).toBe(400);
    expect((await response.json()).message).toBe(
      'Provider "ollama": Enter the API\'s address, such as https://api.openai.com/v1.',
    );
  });

  it("refuses changes from an address other than localhost without APP_PASSWORD", async () => {
    // A provider names the secret it sends as its key, so a page on another name mustn't be able to set one up.
    const response = await call(
      providers.PUT,
      request(
        "PUT",
        {
          default: "",
          providers: [ollama],
        },
        "evil.example:3000",
      ),
    );

    expect(response.status).toBe(403);

    const tried = await call(test.POST, request("POST", { provider: ollama }, "evil.example:3000"));

    expect(tried.status).toBe(403);
  });

  it("tests a provider's settings before they're saved", async () => {
    const response = await call(test.POST, request("POST", { provider: ollama }));

    expect(await response.json()).toEqual({ message: "Mock mode: nothing was sent." });
    const incomplete = await call(test.POST, request("POST", { provider: { ...ollama, defaultModel: "" } }));

    expect(incomplete.status).toBe(400);
  });
});
