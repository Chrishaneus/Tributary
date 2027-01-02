import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { postChatMessage } from "#lib/server/nodes/messaging/chat-webhook.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => new AbortController().signal;
const HOOK = "https://hooks.slack.test/services/T000/B000/secretpart";

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.SECRET_SLACK_WEBHOOK_URL;
});

describe("Slack node", () => {
  it("posts the message as JSON to the webhook from the secret", async () => {
    process.env.SECRET_SLACK_WEBHOOK_URL = HOOK;
    const api = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));

    await postChatMessage({
      service: "slack",
      text: "*Urgent* ticket",
      webhookSecret: "SLACK_WEBHOOK_URL",
      signal: signal(),
      policy: open,
    });
    expect(String(api.mock.calls[0][0])).toBe(HOOK);
    expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({ text: "*Urgent* ticket" });
  });

  it("passes its input on and records what it sent", async () => {
    process.env.SECRET_SLACK_WEBHOOK_URL = HOOK;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));

    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("s", "slack", { text: "New: {{input}}" }), node("o", "output")],
      [edge("t", "s"), edge("s", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "ticket 42",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().outputs.o).toBe("ticket 42");
    expect(recorded.events).toContainEqual(
      expect.objectContaining({
        type: "node-end",
        nodeId: "s",
        meta: { sent: "New: ticket 42" },
      }),
    );
  });

  it("never shows the webhook URL in errors", async () => {
    process.env.SECRET_SLACK_WEBHOOK_URL = HOOK;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("no_service", { status: 404 }));
    const error = await postChatMessage({
      service: "slack",
      text: "hi",
      webhookSecret: "SLACK_WEBHOOK_URL",
      signal: signal(),
      policy: open,
    }).catch((error: Error) => error);

    expect(String(error)).toMatch(/Slack answered 404\. Check that the webhook URL is still active/);
    expect(String(error)).not.toContain("secretpart");
  });

  it("explains a missing or non-https webhook secret", async () => {
    await expect(
      postChatMessage({
        service: "slack",
        text: "hi",
        webhookSecret: "SLACK_WEBHOOK_URL",
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow(/SECRET_SLACK_WEBHOOK_URL/);
    process.env.SECRET_SLACK_WEBHOOK_URL = "http://plain.test/hook";
    await expect(
      postChatMessage({
        service: "slack",
        text: "hi",
        webhookSecret: "SLACK_WEBHOOK_URL",
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow(/must be an https/);
  });
});

describe("Discord node", () => {
  afterEach(() => delete process.env.SECRET_DISCORD_WEBHOOK_URL);

  it("posts the message as Discord's `content` field", async () => {
    process.env.SECRET_DISCORD_WEBHOOK_URL = "https://discord.test/api/webhooks/1/abc";
    const api = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));

    await postChatMessage({
      service: "discord",
      text: "**Deploy** done",
      webhookSecret: "DISCORD_WEBHOOK_URL",
      signal: signal(),
      policy: open,
    });
    expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({ content: "**Deploy** done" });
  });

  it("refuses messages over Discord's 2000-character limit before sending", async () => {
    process.env.SECRET_DISCORD_WEBHOOK_URL = "https://discord.test/api/webhooks/1/abc";
    const api = vi.spyOn(globalThis, "fetch");

    await expect(
      postChatMessage({
        service: "discord",
        text: "x".repeat(2001),
        webhookSecret: "DISCORD_WEBHOOK_URL",
        signal: signal(),
        policy: open,
      }),
    ).rejects.toThrow("Discord messages can be at most 2000 characters; this one has 2001.");
    expect(api).not.toHaveBeenCalled();
  });
});

describe("Teams node", () => {
  afterEach(() => delete process.env.SECRET_TEAMS_WEBHOOK_URL);

  it("posts the message as an Adaptive Card", async () => {
    process.env.SECRET_TEAMS_WEBHOOK_URL = "https://prod.workflows.test/hooks/1";
    const api = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 202 }));

    await postChatMessage({
      service: "teams",
      text: "**Build** failed",
      webhookSecret: "TEAMS_WEBHOOK_URL",
      signal: signal(),
      policy: open,
    });

    const body = JSON.parse(api.mock.calls[0][1]!.body as string);

    expect(body.type).toBe("message");
    expect(body.attachments[0].contentType).toBe("application/vnd.microsoft.card.adaptive");
    expect(body.attachments[0].content.body).toEqual([{ type: "TextBlock", text: "**Build** failed", wrap: true }]);
  });
});
