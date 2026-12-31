// The HTTP, RSS, Browser, Slack, Discord and Teams nodes against the "web" service in
// compose.test.yaml: a sample site and feed over HTTP, and a webhook catcher over HTTPS whose
// certificate npm run test:live trusts (NODE_EXTRA_CA_CERTS). Claude is mocked.
//   docker compose -f compose.test.yaml up -d --wait
//   npm run test:live
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Workflow } from "#lib/common/types.ts";
import { chain, ended, node, outputOf, runWorkflow } from "./run-helpers";

vi.mock("$app/env/private", () => ({
  ANTHROPIC_API_KEY: undefined,
  CLAUDE_SIGN_IN: "api",
  MOCK_CLAUDE: true,
  APP_PASSWORD: undefined,
  NO_SCHEDULES: true,
  MCP_TOKEN: undefined,
  HTTP_BLOCK_PRIVATE: false,
  HTTP_ALLOWED_HOSTS: [],
  CHROMIUM_PATH: process.env.CHROMIUM_PATH || undefined,
  DEFAULT_CLAUDE_MODEL: "claude-opus-5-5",
}));

process.loadEnvFile("docker/test-services/secrets.env");

const SITE = "http://127.0.0.1:8091";
const HOOKS = "https://127.0.0.1:8443";
const START = "Start it with: docker compose -f compose.test.yaml up -d --wait";

let temporaryFolder: string;

beforeAll(async () => {
  try {
    await fetch(`${SITE}/health`, { signal: AbortSignal.timeout(3000) });
  } catch {
    throw new Error(`The web test service isn't running. ${START}`);
  }

  temporaryFolder = await mkdtemp(path.join(tmpdir(), "live-web-"));
  process.env.WORKFLOWS_DIR = path.join(temporaryFolder, "workflows");
  process.env.RUNS_DIR = path.join(temporaryFolder, "runs");
});

afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  delete process.env.RUNS_DIR;
  if (temporaryFolder) {
    await rm(temporaryFolder, {
      recursive: true,
      force: true,
    });
  }
});

let runCount = 0;
/** A workflow of trigger → the given nodes → output, run with `input`. */
async function runChain(
  input: string,
  ...steps: ReturnType<typeof node>[]
) {
  const nodes = [node("trigger", "trigger"), ...steps, node("out", "output")];
  const ids = nodes.map((node) => node.id);
  const workflow: Workflow = {
    id: `web-${Date.now().toString(36)}-${runCount++}`,
    name: "Web test",
    description: "",
    nodes,
    edges: chain(...ids.slice(1).map((id, i) => `${ids[i]}>${id}`)),
  };

  const events = await runWorkflow(workflow, input);
  const end = ended(events);

  return { events, end, output: (id: string) => outputOf(events, id) };
}

/** What the webhook catcher got at /hooks/<name>. */
async function received(name: string): Promise<
  {
    headers: Record<string, string>;
    body: string;
  }[]
> {
  return (await fetch(`${HOOKS}/_requests/${name}`)).json();
}

describe("HTTP node", () => {
  it("fetches a page as text", async () => {
    const { end, output } = await runChain(
      `${SITE}/`,
      node("get", "http", {
        url: "{{input}}",
        extractText: true,
      }),
    );

    expect(end).toMatchObject({ ok: true });
    expect(output("get")).toContain("A small test site for Tributary's live tests.");
    expect(output("get")).not.toContain("<p");
  });

  it("reports a server error", async () => {
    const { end } = await runChain(`${SITE}/status/500`, node("get", "http", { url: "{{input}}" }));

    expect(end.ok).toBe(false);
    expect(end.error).toMatch(/HTTP 500.*Broken on purpose/);
  });

  it("posts over HTTPS with a secret header", async () => {
    await fetch(`${HOOKS}/_requests/http`, { method: "DELETE" });
    const { end } = await runChain(
      "payload",
      node("post", "http", {
        method: "POST",
        url: `${HOOKS}/hooks/http`,
        headers: '{"Content-Type": "text/plain", "X-Token": "{{secret.SLACK_WEBHOOK_URL}}"}',
        body: "got {{input}}",
      }),
    );

    expect(end).toMatchObject({ ok: true });
    const [request] = await received("http");

    expect(request.body).toBe("got payload");
    expect(request.headers["x-token"]).toBe(process.env.SECRET_SLACK_WEBHOOK_URL);
  });
});

describe("RSS node", () => {
  it("reads the feed's items, newest first", async () => {
    const { end, output } = await runChain(`${SITE}/feed.xml`, node("feed", "rss", { limit: 2 }));

    expect(end).toMatchObject({ ok: true });

    const items = JSON.parse(output("feed")!) as {
      title: string;
      link: string;
    }[];

    expect(items.map((item) => item.title)).toEqual(["The Yangtze", "The Nile"]);
    expect(items[0].link).toBe(`${SITE}/rivers.html#yangtze`);
  });

  it("refuses a page that isn't a feed", async () => {
    const { end } = await runChain(`${SITE}/index.html`, node("feed", "rss"));

    expect(end.ok).toBe(false);
    expect(end.error).toMatch(/didn't return an RSS or Atom feed/);
  });
});

describe("Browser node", () => {
  it("reads text that a script adds after the page loads", async () => {
    const { end, output } = await runChain(
      `${SITE}/rivers.html`,
      node("page", "browser", {
        action: "selector",
        selector: "#late",
        waitFor: "text=Rendered by script",
      }),
    );

    expect(end, end.error).toMatchObject({ ok: true });
    expect(output("page")).toContain("Rendered by script");
  });

  it("lists a page's links", async () => {
    const { end, output } = await runChain(`${SITE}/`, node("page", "browser", { action: "links" }));

    expect(end, end.error).toMatchObject({ ok: true });
    expect(output("page")).toContain(`${SITE}/rivers.html#nile`);
  });
});

describe("chat nodes", () => {
  beforeEach(async () => {
    for (const name of ["slack", "discord", "teams"]) {
      await fetch(`${HOOKS}/_requests/${name}`, { method: "DELETE" });
    }
  });

  it.each([
    ["slack", (message: string) => ({ text: message })],
    ["discord", (message: string) => ({ content: message })],
  ] as const)("posts to %s in its format", async (kind, payload) => {
    const { end } = await runChain(`Hello from ${kind}`, node("post", kind, { text: "*{{input}}*" }));

    expect(end, end.error).toMatchObject({ ok: true });

    const requests = await received(kind);

    expect(requests).toHaveLength(1);
    expect(requests[0].headers["content-type"]).toBe("application/json");
    expect(JSON.parse(requests[0].body)).toEqual(payload(`*Hello from ${kind}*`));
  });

  it("posts an Adaptive Card to Teams", async () => {
    const { end } = await runChain("Hello Teams", node("post", "teams"));

    expect(end, end.error).toMatchObject({ ok: true });

    const [request] = await received("teams");
    const card = JSON.parse(request.body).attachments[0];

    expect(card.contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(card.content.body[0]).toMatchObject({
      type: "TextBlock",
      text: "Hello Teams",
    });
  });

  it("explains a webhook that no longer exists, without showing its URL", async () => {
    const { end, events } = await runChain("Hello", node("post", "slack", { webhookSecret: "GONE_WEBHOOK_URL" }));

    expect(end.ok).toBe(false);
    expect(end.error).toMatch(/Slack answered 404\. Check that the webhook URL is still active/);
    expect(JSON.stringify(events)).not.toContain(process.env.SECRET_GONE_WEBHOOK_URL);
  });
});

describe("a whole workflow", () => {
  it("posts the newest feed item to Slack, summarised by Claude", async () => {
    await fetch(`${HOOKS}/_requests/slack`, { method: "DELETE" });
    const { end } = await runChain(
      `${SITE}/feed.xml`,
      node("feed", "rss", { limit: 1 }),
      node("summary", "claude", { prompt: "Summarise: {{input}}" }),
      node("post", "slack", { text: "New post: {{input}}" }),
    );

    expect(end, end.error).toMatchObject({ ok: true });
    const [request] = await received("slack");
    const { text } = JSON.parse(request.body) as { text: string };

    expect(text).toMatch(/^New post: \[mock [^\]]+\] Summarise: /);
    expect(text).toContain("The Yangtze");
  });
});
