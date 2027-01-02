import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
} from "vitest";
import { NODE_DEFAULTS, TEST_MESSAGE_KINDS } from "#lib/common/constants";
import type { NodeConfigMap, TestMessageKind } from "#lib/common/types";
import { sendTestMessage } from "#lib/server/nodes/messaging/test-message.ts";
import {
  connectAccount,
  fakeNetwork,
  reply,
  signal,
} from "#lib/testing/social.ts";

const TEXT = expect.stringMatching(/^Test message from Tributary/);
const net = fakeNetwork();

beforeEach(() => {
  process.env.SECRET_TEST_HOOK = "https://hooks.slack.test/services/T/B/x";
  process.env.SECRET_TEST_TOKEN = "123:secret-token";
});

afterEach(() => {
  delete process.env.SECRET_TEST_HOOK;
  delete process.env.SECRET_TEST_TOKEN;
});

const send = <K extends TestMessageKind>(
  kind: K,
  config: Partial<NodeConfigMap[K]>,
) =>
  sendTestMessage(
    kind,
    {
      ...NODE_DEFAULTS[kind].config,
      ...config,
    },
    signal(),
  );

describe("test messages", () => {
  it("posts a fixed text, not the node's own (which may need a run), to the webhook in the secret", async () => {
    net.routes["https://hooks.slack.test/"] = () => new Response("ok");

    expect(
      await send("slack", {
        text: "Ticket {{input}}",
        webhookSecret: "TEST_HOOK",
      }),
    ).toBe("Sent a test message to the Slack webhook in SECRET_TEST_HOOK.");
    expect(net.calls[0].json).toEqual({ text: TEXT });
  });

  it("goes to a Telegram chat as plain text, not as a reply", async () => {
    net.routes["https://api.telegram.org/bot123:secret-token/sendMessage"] = () =>
      reply({
        ok: true,
        result: { message_id: 1, chat: { id: 42 } },
      });
    const done = await send("telegram", {
      tokenSecret: "TEST_TOKEN",
      chatId: "42",
      parseMode: "MarkdownV2",
      replyTo: "{{message.id}}",
    });

    expect(done).toBe("Sent a test message to the Telegram chat 42.");
    expect(net.calls[0].json).toEqual({
      chat_id: 42,
      text: TEXT,
    });
  });

  it("goes to a WhatsApp number as text, or as the template with sample values", async () => {
    net.routes["https://graph.facebook.com/"] = () => reply({ messages: [{ id: "wamid.1" }] });
    const config = { tokenSecret: "TEST_TOKEN", phoneNumberId: "555", to: "+44 7700 900123" };

    await send("whatsapp", config);
    expect(net.calls[0].json).toMatchObject({
      to: "447700900123",
      type: "text",
      text: { body: TEXT },
    });

    const done = await send("whatsapp", {
      ...config,
      mode: "template",
      template: "order_ready",
      params: "{{input}}\nMonday",
    });

    expect(done).toBe("Sent a test message to +44 7700 900123 on WhatsApp (the template order_ready).");
    expect(net.calls[1].json).toMatchObject({
      template: {
        name: "order_ready",
        components: [{ parameters: [{ text: "test" }, { text: "Monday" }] }],
      },
    });
  });

  it("goes to Viber subscribers", async () => {
    net.routes["https://chatapi.viber.com/"] = () =>
      reply({
        status: 0,
        message_token: 1,
      });
    expect(
      await send("viber", {
        tokenSecret: "TEST_TOKEN",
        receivers: "a1\nb2",
      }),
    ).toBe("Sent a test message to 2 people on Viber.");
    expect(net.calls[0].json).toMatchObject({
      broadcast_list: ["a1", "b2"],
      text: TEXT,
    });
  });

  it("goes to someone who wrote to a Facebook Page", async () => {
    const account = await connectAccount({
      provider: "meta",
      id: "1",
      name: "Ada",
      extra: { pages: [{ id: "77", name: "Shop", accessToken: "page-token" }] },
    });

    net.routes["https://graph.facebook.com/"] = () =>
      reply({
        message_id: "m1",
        recipient_id: "9",
      });
    expect(
      await send("messenger", {
        account,
        page: "77",
        recipient: "9",
      }),
    ).toBe("Sent a test message to 9 on Messenger.");
    expect(net.calls[0].json).toMatchObject({
      recipient: { id: "9" },
      message: { text: TEXT },
    });
  });

  it("goes to a Teams chat as a connected account", async () => {
    const account = await connectAccount({
      provider: "microsoft",
      id: "1",
      name: "Ada",
    });
    const chat = "19:abc@thread.v2";

    net.routes["https://graph.microsoft.com/"] = () => reply({ id: "m1" });
    expect(
      await send("teams", {
        via: "account",
        account,
        action: "chat",
        chat,
        format: "html",
      }),
    ).toBe(`Sent a test message to the Teams chat ${chat}.`);
    expect(net.calls[0].json).toEqual({ body: { contentType: "text", content: TEXT } });
  });

  it("says what's missing, and sends nothing", async () => {
    await expect(send("discord", { webhookSecret: " " })).rejects.toThrow(
      "Enter the secret that holds the webhook URL first.",
    );
    await expect(send("teams", { webhookSecret: "NOT_SET" })).rejects.toThrow("The secret NOT_SET isn't set");
    await expect(send("email", { to: "{{input}}" })).rejects.toThrow("only a run fills in");
    await expect(send("telegram", { chatId: "{{message.chat}}" })).rejects.toThrow("only a run fills in");
    await expect(send("telegram", { action: "updates" })).rejects.toThrow("set to read");
    await expect(send("messenger", { recipient: "9" })).rejects.toThrow("Choose the Facebook account");
    await expect(
      send("whatsapp", {
        phoneNumberId: "555",
        to: "0770",
      }),
    ).rejects.toThrow("country code");
    await expect(sendTestMessage("slack", null, signal())).rejects.toThrow("config must be an object");
    expect(net.calls).toEqual([]);
  });

  it("can't be sent by a new node of any kind until it's set up", async () => {
    for (const kind of TEST_MESSAGE_KINDS) {
      await expect(send(kind, {}), kind).rejects.toThrow();
    }

    expect(net.calls).toEqual([]);
  });
});
