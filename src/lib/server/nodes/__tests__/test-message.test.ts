import { afterEach, describe, expect, it, vi } from "vitest";
import { sendTestMessage, TEST_TEXT } from "#lib/server/nodes/test-message.ts";

const open = { blockPrivate: false, allowedHosts: [] };
const signal = () => new AbortController().signal;

afterEach(() => {
  vi.restoreAllMocks();
  delete process.env.SECRET_TEST_HOOK;
});

describe("test messages", () => {
  it("posts the fixed text, not the node's own (which may need a run), to the webhook in the secret", async () => {
    process.env.SECRET_TEST_HOOK = "https://hooks.slack.test/services/T/B/x";
    const api = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("ok"));
    const done = await sendTestMessage(
      "slack",
      { text: "Ticket {{input}}", webhookSecret: "TEST_HOOK" },
      signal(),
      open,
    );

    expect(done).toBe("Sent a test message to Slack.");
    expect(JSON.parse(api.mock.calls[0][1]!.body as string)).toEqual({ text: TEST_TEXT });
    expect(String(api.mock.calls[0][0])).toBe("https://hooks.slack.test/services/T/B/x");
  });

  it("says what's missing, and never shows a secret's value", async () => {
    const api = vi.spyOn(globalThis, "fetch");
    await expect(sendTestMessage("discord", { webhookSecret: " " }, signal(), open)).rejects.toThrow(
      "Enter the secret that holds the webhook URL first.",
    );
    await expect(sendTestMessage("teams", { webhookSecret: "TEST_HOOK" }, signal(), open)).rejects.toThrow(
      "The secret TEST_HOOK isn't set",
    );
    await expect(
      sendTestMessage("email", { to: "{{input}}", from: "", smtpSecret: "SMTP" }, signal(), open),
    ).rejects.toThrow("only a run fills in");
    await expect(sendTestMessage("email", { to: "a@b.example", smtpSecret: "" }, signal(), open)).rejects.toThrow(
      "SMTP URL first",
    );
    await expect(sendTestMessage("slack", null, signal(), open)).rejects.toThrow("Send the node's settings.");
    expect(api).not.toHaveBeenCalled();
  });
});
