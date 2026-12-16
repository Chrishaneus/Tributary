import { afterEach, describe, expect, it, vi } from "vitest";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { postChatMessage } from "#lib/server/nodes/chat-webhook.ts";
import { edge, node, recorder, workflow } from "#lib/testing/workflow-builders.ts";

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
    await postChatMessage("slack", "*Urgent* ticket", "SLACK_WEBHOOK_URL", signal(), open);
    expect(String(api.mock.calls[0][0])).toBe(HOOK);
    expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({ text: "*Urgent* ticket" });
  });

  it("passes its input on and records what it sent", async () => {
    process.env.SECRET_SLACK_WEBHOOK_URL = HOOK;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("s", "slack", { text: "New: {{input}}" }), node("o", "output")],
      [edge("t", "s"), edge("s", "o")],
    );
    await runWorkflow(wf, "ticket 42", r.emit, signal());
    expect(r.end().outputs.o).toBe("ticket 42");
    expect(r.events).toContainEqual(
      expect.objectContaining({ type: "node-end", nodeId: "s", meta: { sent: "New: ticket 42" } }),
    );
  });

  it("never shows the webhook URL in errors", async () => {
    process.env.SECRET_SLACK_WEBHOOK_URL = HOOK;
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("no_service", { status: 404 }));
    const error = await postChatMessage("slack", "hi", "SLACK_WEBHOOK_URL", signal(), open).catch((e: Error) => e);
    expect(String(error)).toMatch(/Slack answered 404\. Check that the webhook URL is still active/);
    expect(String(error)).not.toContain("secretpart");
  });

  it("explains a missing or non-https webhook secret", async () => {
    await expect(postChatMessage("slack", "hi", "SLACK_WEBHOOK_URL", signal(), open)).rejects.toThrow(
      /SECRET_SLACK_WEBHOOK_URL/,
    );
    process.env.SECRET_SLACK_WEBHOOK_URL = "http://plain.test/hook";
    await expect(postChatMessage("slack", "hi", "SLACK_WEBHOOK_URL", signal(), open)).rejects.toThrow(
      /must be an https/,
    );
  });
});
